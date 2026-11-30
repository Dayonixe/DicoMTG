use std::{
    collections::HashSet,
    error::Error,
    fmt, fs,
    fs::{File, FileTimes, OpenOptions},
    io::{self, Read, Seek, Write},
    path::{Path, PathBuf},
    sync::{Condvar, Mutex, MutexGuard},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use sha2::{Digest, Sha256};
use ureq::Agent;

use crate::card_localization::pace_scryfall_api;

const MAX_IMAGE_BYTES: usize = 5 * 1024 * 1024;
const MAX_IMAGE_DOWNLOADS: usize = 3;
pub const CARD_IMAGE_CACHE_CAPACITY_BYTES: u64 = 250 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CardImageCacheStats {
    image_count: usize,
    total_bytes: u64,
}

impl CardImageCacheStats {
    #[must_use]
    pub fn image_count(self) -> usize {
        self.image_count
    }

    #[must_use]
    pub fn total_bytes(self) -> u64 {
        self.total_bytes
    }

    #[must_use]
    pub fn capacity_bytes(self) -> u64 {
        CARD_IMAGE_CACHE_CAPACITY_BYTES
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CardImageSize {
    Small,
    Normal,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CardImageFace {
    Front,
    Back,
}

#[derive(Debug)]
pub enum CardImageError {
    InvalidRequest(&'static str),
    InvalidImage,
    TooLarge,
    Io(io::Error),
    Http(ureq::Error),
}

impl fmt::Display for CardImageError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidRequest(message) => {
                write!(formatter, "invalid card image request: {message}")
            }
            Self::InvalidImage => write!(formatter, "the downloaded card image is not a JPEG"),
            Self::TooLarge => write!(formatter, "the downloaded card image exceeds 5 MiB"),
            Self::Io(error) => write!(formatter, "card image cache I/O error: {error}"),
            Self::Http(error) => write!(formatter, "card image download failed: {error}"),
        }
    }
}

impl Error for CardImageError {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        match self {
            Self::Io(error) => Some(error),
            Self::Http(error) => Some(error),
            Self::InvalidRequest(_) | Self::InvalidImage | Self::TooLarge => None,
        }
    }
}

impl From<io::Error> for CardImageError {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}

impl From<ureq::Error> for CardImageError {
    fn from(error: ureq::Error) -> Self {
        Self::Http(error)
    }
}

#[derive(Default)]
struct CacheState {
    generation: u64,
    usage: Option<CacheUsage>,
}

struct CacheUsage {
    revision: u64,
    directory_modified: SystemTime,
    bytes: u64,
}

#[derive(Default)]
struct ActiveDownloads {
    paths: HashSet<PathBuf>,
    api_active: bool,
}

struct DownloadSlot<'a> {
    cache: &'a CardImageCache,
    path: &'a Path,
    api: bool,
}

impl Drop for DownloadSlot<'_> {
    fn drop(&mut self) {
        if let Ok(mut downloads) = self.cache.downloads.lock() {
            downloads.paths.remove(self.path);
            if self.api {
                downloads.api_active = false;
            }
        }
        self.cache.download_ready.notify_all();
    }
}

pub struct CardImageCache {
    directory: PathBuf,
    state: Mutex<CacheState>,
    downloads: Mutex<ActiveDownloads>,
    download_ready: Condvar,
    agent: Agent,
}

impl CardImageCache {
    #[must_use]
    pub fn new(directory: PathBuf) -> Self {
        Self {
            directory,
            state: Mutex::new(CacheState::default()),
            downloads: Mutex::new(ActiveDownloads::default()),
            download_ready: Condvar::new(),
            agent: Agent::new_with_config(
                Agent::config_builder()
                    .https_only(true)
                    .timeout_global(Some(Duration::from_secs(30)))
                    .build(),
            ),
        }
    }

    pub fn load(
        &self,
        scryfall_id: Option<&str>,
        set_code: &str,
        collector_number: &str,
        size: CardImageSize,
        face: CardImageFace,
    ) -> Result<Vec<u8>, CardImageError> {
        self.load_with(scryfall_id, set_code, collector_number, size, face, |url| {
            download_image(&self.agent, url)
        })
    }

    fn reserve_download<'a>(
        &'a self,
        path: &'a Path,
        api: bool,
    ) -> Result<DownloadSlot<'a>, CardImageError> {
        let mut downloads = self
            .download_ready
            .wait_while(lock_cache(&self.downloads)?, |active| {
                active.paths.len() >= MAX_IMAGE_DOWNLOADS
                    || active.paths.contains(path)
                    || (api && active.api_active)
            })
            .map_err(|_| io::Error::other("local image download lock is poisoned"))?;
        downloads.paths.insert(path.to_owned());
        if api {
            downloads.api_active = true;
        }
        Ok(DownloadSlot {
            cache: self,
            path,
            api,
        })
    }

    fn load_with(
        &self,
        scryfall_id: Option<&str>,
        set_code: &str,
        collector_number: &str,
        size: CardImageSize,
        face: CardImageFace,
        download: impl FnOnce(&str) -> Result<Vec<u8>, CardImageError>,
    ) -> Result<Vec<u8>, CardImageError> {
        let url = card_image_url(scryfall_id, set_code, collector_number, size, face)?;
        let path = cache_path(
            &self.directory,
            scryfall_id,
            set_code,
            collector_number,
            size,
            face,
        );
        let generation = {
            let state = lock_cache(&self.state)?;
            if let Some(bytes) = read_cached_image(&path)? {
                return Ok(bytes);
            }
            state.generation
        };

        // Coalesce identical downloads and keep API fallbacks serialized.
        let _download =
            self.reserve_download(&path, url.starts_with("https://api.scryfall.com/"))?;
        {
            let _cache = lock_cache(&self.state)?;
            if let Some(bytes) = read_cached_image(&path)? {
                return Ok(bytes);
            }
        }
        let bytes = download(&url)?;
        if bytes.len() > MAX_IMAGE_BYTES {
            return Err(CardImageError::TooLarge);
        }
        if !is_jpeg(&bytes) {
            return Err(CardImageError::InvalidImage);
        }

        // A clear during the download must not repopulate the cache.
        let mut state = lock_cache(&self.state)?;
        if state.generation == generation {
            store_cached_image(
                &self.directory,
                &path,
                &bytes,
                &mut state,
                CARD_IMAGE_CACHE_CAPACITY_BYTES,
            )?;
        }
        Ok(bytes)
    }

    pub fn stats(&self) -> Result<CardImageCacheStats, CardImageError> {
        let _cache = lock_cache(&self.state)?;
        card_image_cache_stats(&self.directory)
    }

    pub fn clear(&self) -> Result<CardImageCacheStats, CardImageError> {
        let mut state = lock_cache(&self.state)?;
        state.generation = state.generation.wrapping_add(1);
        state.usage = None;
        let _disk = match lock_disk_cache(&self.directory) {
            Ok(mut file) => {
                advance_cache_revision(&mut file)?;
                Some(file)
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => None,
            Err(error) => return Err(error.into()),
        };
        clear_card_image_cache(&self.directory)
    }
}

fn lock_cache<T>(lock: &Mutex<T>) -> Result<MutexGuard<'_, T>, CardImageError> {
    lock.lock()
        .map_err(|_| io::Error::other("local image cache lock is poisoned").into())
}

fn lock_disk_cache(directory: &Path) -> io::Result<File> {
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(directory.join(".cache.lock"))?;
    file.lock()?;
    Ok(file)
}

// Update the revision before changing files so other processes invalidate their byte counts.
fn advance_cache_revision(file: &mut File) -> io::Result<u64> {
    let mut bytes = [0; 8];
    let revision = match file.read_exact(&mut bytes) {
        Ok(()) => u64::from_le_bytes(bytes).wrapping_add(1),
        Err(error) if error.kind() == io::ErrorKind::UnexpectedEof => 1,
        Err(error) => return Err(error),
    };
    file.rewind()?;
    file.write_all(&revision.to_le_bytes())?;
    Ok(revision)
}

fn store_cached_image(
    directory: &Path,
    path: &Path,
    bytes: &[u8],
    state: &mut CacheState,
    capacity: u64,
) -> Result<(), CardImageError> {
    fs::create_dir_all(directory)?;
    let mut disk = lock_disk_cache(directory)?;
    let revision = advance_cache_revision(&mut disk)?;
    let stamp = fs::metadata(directory)?.modified().ok();
    let total = match state.usage.take() {
        Some(known)
            if known.revision.wrapping_add(1) == revision
                && Some(known.directory_modified) == stamp =>
        {
            known.bytes
        }
        _ => card_image_cache_stats(directory)?.total_bytes(),
    };
    let replaced = match fs::metadata(path) {
        Ok(metadata) => metadata.len(),
        Err(error) if error.kind() == io::ErrorKind::NotFound => 0,
        Err(error) => return Err(error.into()),
    };
    fs::write(path, bytes)?;
    let mut total = total.saturating_sub(replaced) + bytes.len() as u64;
    if total > capacity {
        total = prune_card_image_cache(directory, capacity, Some(path))?;
    }
    state.usage = fs::metadata(directory)?
        .modified()
        .ok()
        .map(|directory_modified| CacheUsage {
            revision,
            directory_modified,
            bytes: total,
        });
    Ok(())
}

pub fn load_card_image(
    cache_directory: impl AsRef<Path>,
    scryfall_id: Option<&str>,
    set_code: &str,
    collector_number: &str,
    size: CardImageSize,
    face: CardImageFace,
) -> Result<Vec<u8>, CardImageError> {
    CardImageCache::new(cache_directory.as_ref().to_path_buf()).load(
        scryfall_id,
        set_code,
        collector_number,
        size,
        face,
    )
}

fn read_cached_image(path: &Path) -> Result<Option<Vec<u8>>, CardImageError> {
    match fs::read(path) {
        Ok(bytes) if is_jpeg(&bytes) && bytes.len() <= MAX_IMAGE_BYTES => {
            touch_cache_file(path)?;
            Ok(Some(bytes))
        }
        Ok(_) => Ok(None),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.into()),
    }
}

pub fn card_image_cache_stats(
    cache_directory: impl AsRef<Path>,
) -> Result<CardImageCacheStats, CardImageError> {
    let entries = cache_entries(cache_directory.as_ref())?;
    Ok(CardImageCacheStats {
        image_count: entries.len(),
        total_bytes: entries.iter().map(|entry| entry.bytes).sum(),
    })
}

pub fn clear_card_image_cache(
    cache_directory: impl AsRef<Path>,
) -> Result<CardImageCacheStats, CardImageError> {
    let cache_directory = cache_directory.as_ref();
    for entry in cache_entries(cache_directory)? {
        fs::remove_file(entry.path)?;
    }
    card_image_cache_stats(cache_directory)
}

#[derive(Debug)]
struct CacheEntry {
    path: PathBuf,
    bytes: u64,
    modified: SystemTime,
}

fn cache_entries(directory: &Path) -> Result<Vec<CacheEntry>, CardImageError> {
    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.into()),
    };
    let mut images = Vec::new();
    for entry in entries {
        let entry = entry?;
        let path = entry.path();
        if !is_cache_file(&path) {
            continue;
        }
        let metadata = entry.metadata()?;
        if metadata.is_file() {
            images.push(CacheEntry {
                path,
                bytes: metadata.len(),
                modified: metadata.modified().unwrap_or(UNIX_EPOCH),
            });
        }
    }
    Ok(images)
}

fn prune_card_image_cache(
    directory: &Path,
    capacity_bytes: u64,
    protected_path: Option<&Path>,
) -> Result<u64, CardImageError> {
    let mut entries = cache_entries(directory)?;
    let mut total_bytes = entries.iter().map(|entry| entry.bytes).sum::<u64>();
    if total_bytes <= capacity_bytes {
        return Ok(total_bytes);
    }
    entries.sort_by(|left, right| {
        let left_is_protected = protected_path.is_some_and(|path| path == left.path);
        let right_is_protected = protected_path.is_some_and(|path| path == right.path);
        left_is_protected
            .cmp(&right_is_protected)
            .then_with(|| left.modified.cmp(&right.modified))
    });

    for entry in entries {
        if total_bytes <= capacity_bytes {
            break;
        }
        fs::remove_file(entry.path)?;
        total_bytes = total_bytes.saturating_sub(entry.bytes);
    }
    Ok(total_bytes)
}

fn touch_cache_file(path: &Path) -> Result<(), CardImageError> {
    OpenOptions::new()
        .write(true)
        .open(path)?
        .set_times(FileTimes::new().set_modified(SystemTime::now()))?;
    Ok(())
}

fn is_cache_file(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| {
            (name.starts_with("small-") || name.starts_with("normal-")) && name.ends_with(".jpg")
        })
}

fn card_image_url(
    scryfall_id: Option<&str>,
    set_code: &str,
    collector_number: &str,
    size: CardImageSize,
    face: CardImageFace,
) -> Result<String, CardImageError> {
    let size = size.as_str();
    let face = face.as_str();
    if let Some(id) = scryfall_id.map(str::trim).filter(|id| is_scryfall_id(id)) {
        let id = id.to_ascii_lowercase();
        return Ok(format!(
            "https://cards.scryfall.io/{size}/{face}/{}/{}/{id}.jpg",
            &id[0..1],
            &id[1..2]
        ));
    }

    let set_code = set_code.trim();
    let collector_number = collector_number.trim();
    if set_code.is_empty() || set_code.len() > 32 {
        return Err(CardImageError::InvalidRequest("invalid set code"));
    }
    if collector_number.is_empty() || collector_number.len() > 128 {
        return Err(CardImageError::InvalidRequest("invalid collector number"));
    }

    Ok(format!(
        "https://api.scryfall.com/cards/{}/{}?format=image&version={size}&face={face}",
        encode_path_segment(&set_code.to_ascii_lowercase()),
        encode_path_segment(collector_number)
    ))
}

impl CardImageSize {
    fn as_str(self) -> &'static str {
        match self {
            Self::Small => "small",
            Self::Normal => "normal",
        }
    }
}

impl CardImageFace {
    fn as_str(self) -> &'static str {
        match self {
            Self::Front => "front",
            Self::Back => "back",
        }
    }
}

fn cache_path(
    directory: &Path,
    scryfall_id: Option<&str>,
    set_code: &str,
    collector_number: &str,
    size: CardImageSize,
    face: CardImageFace,
) -> PathBuf {
    let key = scryfall_id
        .map(str::trim)
        .filter(|id| is_scryfall_id(id))
        .map(str::to_ascii_lowercase)
        .unwrap_or_else(|| {
            let mut hasher = Sha256::new();
            hasher.update(set_code.trim().to_ascii_lowercase());
            hasher.update([0]);
            hasher.update(collector_number.trim());
            format!("{:x}", hasher.finalize())
        });
    let face_suffix = match face {
        CardImageFace::Front => "",
        CardImageFace::Back => "-back",
    };
    directory.join(format!("{}{face_suffix}-{key}.jpg", size.as_str()))
}

fn download_image(agent: &Agent, url: &str) -> Result<Vec<u8>, CardImageError> {
    if url.starts_with("https://api.scryfall.com/") {
        pace_scryfall_api();
    }
    let response = agent.get(url).call()?;
    let mut reader = response
        .into_body()
        .into_reader()
        .take(MAX_IMAGE_BYTES as u64 + 1);
    let mut bytes = Vec::new();
    reader.read_to_end(&mut bytes)?;
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err(CardImageError::TooLarge);
    }
    Ok(bytes)
}

fn is_jpeg(bytes: &[u8]) -> bool {
    bytes.starts_with(&[0xff, 0xd8, 0xff]) && bytes.ends_with(&[0xff, 0xd9])
}

pub(crate) fn is_scryfall_id(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 36
        && bytes.iter().enumerate().all(|(index, byte)| match index {
            8 | 13 | 18 | 23 => *byte == b'-',
            _ => byte.is_ascii_hexdigit(),
        })
        && matches!(bytes[14].to_ascii_lowercase(), b'1'..=b'5')
        && matches!(bytes[19].to_ascii_lowercase(), b'8' | b'9' | b'a' | b'b')
}

pub(crate) fn encode_path_segment(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            encoded.push(char::from(byte));
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    encoded
}

#[cfg(test)]
mod tests {
    use std::{
        cell::Cell,
        fs::{self, File, FileTimes},
        path::Path,
        time::{Duration, UNIX_EPOCH},
    };

    use super::{
        CacheState, CardImageCache, CardImageError, CardImageFace, CardImageSize, cache_path,
        card_image_cache_stats, card_image_url, clear_card_image_cache, prune_card_image_cache,
        store_cached_image,
    };

    const ID: &str = "5feddbd0-3d29-4428-b70d-107c1e26930d";
    const JPEG: &[u8] = &[0xff, 0xd8, 0xff, 0xdb, 0x00, 0x01, 0xff, 0xd9];

    #[test]
    fn ui_007_uses_the_static_cdn_and_a_safe_legacy_fallback() {
        assert_eq!(
            card_image_url(
                Some(ID),
                "WWK",
                "1",
                CardImageSize::Small,
                CardImageFace::Front,
            )
            .unwrap(),
            format!("https://cards.scryfall.io/small/front/5/f/{ID}.jpg")
        );
        assert_eq!(
            card_image_url(
                None,
                "T ST",
                "001/a",
                CardImageSize::Normal,
                CardImageFace::Front,
            )
            .unwrap(),
            "https://api.scryfall.com/cards/t%20st/001%2Fa?format=image&version=normal&face=front"
        );
    }

    #[test]
    fn ui_007_uses_a_distinct_url_and_cache_entry_for_the_back_face() {
        assert_eq!(
            card_image_url(
                Some(ID),
                "VOW",
                "141",
                CardImageSize::Normal,
                CardImageFace::Back,
            )
            .unwrap(),
            format!("https://cards.scryfall.io/normal/back/5/f/{ID}.jpg")
        );
        assert_ne!(
            cache_path(
                Path::new("cache"),
                Some(ID),
                "VOW",
                "141",
                CardImageSize::Normal,
                CardImageFace::Front,
            ),
            cache_path(
                Path::new("cache"),
                Some(ID),
                "VOW",
                "141",
                CardImageSize::Normal,
                CardImageFace::Back,
            )
        );
    }

    #[test]
    fn ui_007_downloads_once_then_reads_the_persistent_cache() {
        let directory = std::env::temp_dir().join(format!(
            "dicomtg-image-cache-{}-{}",
            std::process::id(),
            line!()
        ));
        let calls = Cell::new(0);
        let cache = CardImageCache::new(directory.clone());

        let first = cache
            .load_with(
                Some(ID),
                "WWK",
                "1",
                CardImageSize::Normal,
                CardImageFace::Front,
                |_| {
                    calls.set(calls.get() + 1);
                    Ok(JPEG.to_vec())
                },
            )
            .unwrap();
        let cached = directory.join(format!("normal-{ID}.jpg"));
        let old_modified = UNIX_EPOCH + Duration::from_secs(1);
        File::options()
            .write(true)
            .open(&cached)
            .unwrap()
            .set_times(FileTimes::new().set_modified(old_modified))
            .unwrap();
        let second = cache
            .load_with(
                Some(ID),
                "WWK",
                "1",
                CardImageSize::Normal,
                CardImageFace::Front,
                |_| panic!("a cache hit must not use the network"),
            )
            .unwrap();

        assert_eq!(first, JPEG);
        assert_eq!(second, JPEG);
        assert_eq!(calls.get(), 1);
        assert!(fs::metadata(cached).unwrap().modified().unwrap() > old_modified);
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn ui_007_rejects_non_jpeg_responses() {
        let directory = std::env::temp_dir().join(format!(
            "dicomtg-image-cache-{}-{}",
            std::process::id(),
            line!()
        ));

        let error = CardImageCache::new(directory.clone())
            .load_with(
                Some(ID),
                "WWK",
                "1",
                CardImageSize::Normal,
                CardImageFace::Front,
                |_| Ok(b"not an image".to_vec()),
            )
            .expect_err("invalid remote content must not be cached");

        assert!(matches!(error, CardImageError::InvalidImage));
        assert!(!directory.exists());
    }

    #[test]
    fn cached_reads_and_clear_do_not_wait_for_a_download() {
        use std::{sync::mpsc, thread};

        let directory = test_directory(line!());
        let cache = CardImageCache::new(directory.clone());
        let (size, face) = (CardImageSize::Small, CardImageFace::Front);
        cache
            .load_with(None, "TST", "1", size, face, |_| Ok(JPEG.to_vec()))
            .unwrap();
        thread::scope(|scope| {
            let (started, started_rx) = mpsc::channel();
            let (release, release_rx) = mpsc::channel();
            let (available, available_rx) = mpsc::channel();
            let cache = &cache;
            let cold = scope.spawn(move || {
                cache.load_with(None, "TST", "2", size, face, |_| {
                    started.send(()).unwrap();
                    release_rx.recv().unwrap();
                    Ok(JPEG.to_vec())
                })
            });
            started_rx.recv().unwrap();
            let warm = scope.spawn(move || {
                let bytes = cache
                    .load_with(None, "TST", "1", size, face, |_| panic!("already cached"))
                    .unwrap();
                available.send((bytes, cache.clear().unwrap())).unwrap();
            });
            let result = available_rx.recv_timeout(Duration::from_secs(2));
            release.send(()).unwrap();
            let (bytes, cleared) =
                result.expect("cache access must finish while the download is paused");
            assert_eq!(bytes, JPEG);
            assert_eq!(cleared.image_count(), 0);
            assert_eq!(cold.join().unwrap().unwrap(), JPEG);
            warm.join().unwrap();
        });
        assert_eq!(cache.stats().unwrap().image_count(), 0);
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn distinct_images_download_in_parallel_and_matching_requests_share_the_cache() {
        use std::{sync::mpsc, thread};

        let directory = test_directory(line!());
        let cache = CardImageCache::new(directory.clone());
        let size = CardImageSize::Small;
        thread::scope(|scope| {
            let (started, started_rx) = mpsc::channel();
            let (release, release_rx) = mpsc::channel();
            let (available, available_rx) = mpsc::channel();
            let cache = &cache;
            let front = scope.spawn(move || {
                cache.load_with(Some(ID), "TST", "1", size, CardImageFace::Front, |_| {
                    started.send(()).unwrap();
                    release_rx.recv().unwrap();
                    Ok(JPEG.to_vec())
                })
            });
            started_rx.recv().unwrap();
            let matching = scope.spawn(move || {
                cache.load_with(Some(ID), "TST", "1", size, CardImageFace::Front, |_| {
                    panic!("front download already in progress")
                })
            });
            scope.spawn(move || {
                let back = cache.load_with(Some(ID), "TST", "1", size, CardImageFace::Back, |_| {
                    Ok(JPEG.to_vec())
                });
                available.send(back).unwrap();
            });
            let back = available_rx.recv_timeout(Duration::from_secs(2));
            release.send(()).unwrap();
            assert_eq!(back.expect("independent download").unwrap(), JPEG);
            assert_eq!(front.join().unwrap().unwrap(), JPEG);
            assert_eq!(matching.join().unwrap().unwrap(), JPEG);
        });
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn independent_cache_writers_share_the_disk_limit() {
        let directory = test_directory(line!());
        let paths =
            ["small-one.jpg", "small-two.jpg", "small-three.jpg"].map(|name| directory.join(name));
        let mut first = CacheState::default();
        let mut second = CacheState::default();
        let capacity = 2 * JPEG.len() as u64;
        store_cached_image(&directory, &paths[0], JPEG, &mut first, capacity).unwrap();
        store_cached_image(&directory, &paths[1], JPEG, &mut second, capacity).unwrap();
        write_jpeg(&paths[0], JPEG.len(), 1);
        write_jpeg(&paths[1], JPEG.len(), 2);
        store_cached_image(&directory, &paths[2], JPEG, &mut first, capacity).unwrap();
        assert!(!paths[0].exists());
        assert!(paths[1].exists() && paths[2].exists());
        assert_eq!(
            card_image_cache_stats(&directory).unwrap().total_bytes(),
            capacity
        );
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn ui_009_evicts_the_least_recently_used_images() {
        let directory = test_directory(line!());
        fs::create_dir_all(&directory).unwrap();
        let oldest = directory.join("small-oldest.jpg");
        let recent = directory.join("small-recent.jpg");
        write_jpeg(&oldest, 8, 1);
        write_jpeg(&recent, 8, 2);

        prune_card_image_cache(&directory, 8, None).unwrap();

        assert!(!oldest.exists());
        assert!(recent.exists());
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn ui_009_reports_and_clears_only_cached_images() {
        let directory = test_directory(line!());
        fs::create_dir_all(&directory).unwrap();
        write_jpeg(&directory.join("small-one.jpg"), 8, 1);
        write_jpeg(&directory.join("normal-two.jpg"), 12, 2);
        fs::write(directory.join("keep.txt"), b"keep").unwrap();

        let before = card_image_cache_stats(&directory).unwrap();
        let after = clear_card_image_cache(&directory).unwrap();

        assert_eq!(before.image_count(), 2);
        assert_eq!(before.total_bytes(), 20);
        assert_eq!(before.capacity_bytes(), 250 * 1024 * 1024);
        assert_eq!(after.image_count(), 0);
        assert_eq!(after.total_bytes(), 0);
        assert!(directory.join("keep.txt").exists());
        fs::remove_dir_all(directory).unwrap();
    }

    fn test_directory(line: u32) -> std::path::PathBuf {
        std::env::temp_dir().join(format!("dicomtg-image-cache-{}-{line}", std::process::id()))
    }

    fn write_jpeg(path: &std::path::Path, size: usize, modified_seconds: u64) {
        let mut bytes = vec![0_u8; size];
        bytes[..3].copy_from_slice(&[0xff, 0xd8, 0xff]);
        bytes[size - 2..].copy_from_slice(&[0xff, 0xd9]);
        fs::write(path, bytes).unwrap();
        File::options()
            .write(true)
            .open(path)
            .unwrap()
            .set_times(
                FileTimes::new().set_modified(UNIX_EPOCH + Duration::from_secs(modified_seconds)),
            )
            .unwrap();
    }
}
