use std::{
    error::Error,
    fs,
    io::Cursor,
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};

use dicomtg_core::{
    CardCandidate, CardCollectionLookup, CardFinish, CollectionSnapshot, CollectionStore,
    build_collection, import_dragonshield_csv,
};

#[test]
fn col_009_new_store_starts_without_collection() -> Result<(), Box<dyn Error>> {
    let store = CollectionStore::in_memory()?;

    assert!(store.collections()?.is_empty());
    assert!(store.load_collection()?.items().is_empty());
    Ok(())
}

#[test]
fn reports_card_quantities_only_in_selected_collections_with_copies() -> Result<(), Box<dyn Error>> {
    let mut store = CollectionStore::in_memory()?;
    let first = import_dragonshield_csv(concat!(
        "Quantity,Card Name,Set Code,Card Number,Printing\n",
        "2,Abrade,DOM,117,Normal\n",
        "1,Abrade,DOM,117,Foil\n",
        "4,Abrade,TST,12,Normal\n",
    ).as_bytes())?;
    let printing = CardCandidate::new("abrade", "Abrade", "DOM", "117");
    store.create_collection("Ma collection", &build_collection(first, &[printing])?)?;
    let friend = matched_collection_with_quantity("abrade-other", "Abrade", "HOU", "83", 5)?;
    store.create_collection("Une amie", &friend)?;
    store.create_collection("Autres cartes", &matched_collection("opt", "Opt", "DOM", "60")?)?;
    let hidden = store.create_collection("Masquée", &friend)?;
    store.set_collection_selected(hidden, false)?;

    let quantities = store.card_collection_quantities(&[
        CardCollectionLookup {
            uuids: ["abrade", "abrade-other", "abrade"].map(str::to_owned).into(),
            unresolved_names: vec![],
        },
        CardCollectionLookup {
            uuids: vec![],
            unresolved_names: vec!["Abrade".into()],
        },
        CardCollectionLookup {
            uuids: vec!["unowned".into()],
            unresolved_names: vec![],
        },
    ])?;
    let names_and_counts = quantities.iter().map(|variant| {
        variant.iter().map(|entry| (entry.name.as_str(), entry.quantity)).collect::<Vec<_>>()
    }).collect::<Vec<_>>();
    assert_eq!(names_and_counts, [
        vec![("Ma collection", 3), ("Une amie", 5)],
        vec![("Ma collection", 4)],
        vec![],
    ]);
    Ok(())
}

#[test]
fn named_collection_retains_drive_link_and_cards_when_renamed() -> Result<(), Box<dyn Error>> {
    let path = temporary_database_path()?;
    let original = diagnostic_collection()?;
    let link = "https://drive.google.com/file/d/fixture-id/view";
    let mut store = CollectionStore::open(&path)?;
    let id = store.create_collection_with_drive_url("Original", &original, Some(link))?;
    store.update_named_collection(id, "Renommée", None, None)?;
    drop(store);

    let store = CollectionStore::open(&path)?;
    assert_eq!(store.collections()?[0].name(), "Renommée");
    assert_eq!(store.collections()?[0].drive_url(), Some(link));
    assert_eq!(store.load_collection_by_id(id)?, original);
    drop(store);
    fs::remove_file(path)?;
    Ok(())
}

#[test]
fn deletion_is_scoped_and_deleted_ids_cannot_target_another_collection()
-> Result<(), Box<dyn Error>> {
    let mut store = CollectionStore::in_memory()?;
    let removed = diagnostic_collection()?;
    let kept = matched_collection("abrade", "Abrade", "DOM", "117")?;
    let kept_id = store.create_collection("Keep", &kept)?;
    let removed_id = store.create_collection("Remove", &removed)?;

    store.delete_collection(removed_id)?;
    assert_eq!(store.load_collection()?, kept);
    assert_eq!(store.collections()?[0].id(), kept_id);
    assert!(store.load_collection_if_present(removed_id)?.is_none());
    assert!(!store.replace_collection_if_unchanged(removed_id, &removed, &kept)?);

    let new_id = store.create_collection("Remove", &kept)?;
    assert_ne!(new_id, removed_id);
    assert!(
        store
            .update_named_collection(removed_id, "Stale", None, Some(&removed))
            .is_err()
    );
    assert_eq!(store.load_collection_by_id(new_id)?, kept);
    Ok(())
}

#[test]
fn col_006_replace_is_idempotent_and_round_trips_diagnostics() -> Result<(), Box<dyn Error>> {
    let mut store = CollectionStore::in_memory()?;
    let collection = diagnostic_collection()?;

    store.replace_collection(&collection)?;
    store.replace_collection(&collection)?;

    assert_eq!(store.load_collection()?, collection);
    Ok(())
}

#[test]
fn col_006_failed_replace_keeps_the_previous_collection() -> Result<(), Box<dyn Error>> {
    let path = temporary_database_path()?;
    let mut store = CollectionStore::open(&path)?;
    let initial = matched_collection("initial", "Abrade", "DOM", "117")?;
    store.replace_collection(&initial)?;

    let guard = rusqlite::Connection::open(&path)?;
    guard.execute_batch(
        "CREATE TRIGGER reject_blocked_uuid
         BEFORE INSERT ON collection_items
         WHEN NEW.uuid = 'blocked'
         BEGIN
             SELECT RAISE(ABORT, 'forced failure');
         END;",
    )?;
    drop(guard);

    let replacement = matched_collection("blocked", "Opt", "DOM", "60")?;
    assert!(store.replace_collection(&replacement).is_err());
    let id = store.collections()?[0].id();
    assert!(
        store
            .update_named_collection(
                id,
                "Renamed",
                Some(Some("https://drive.google.com/open?id=abc")),
                Some(&replacement),
            )
            .is_err()
    );
    assert_eq!(store.collections()?[0].name(), "Ma collection");
    assert_eq!(store.collections()?[0].drive_url(), None);
    assert_eq!(store.load_collection()?, initial);

    drop(store);
    let reopened = CollectionStore::open(&path)?;
    assert_eq!(reopened.load_collection()?, initial);
    drop(reopened);
    fs::remove_file(path)?;
    Ok(())
}

#[test]
fn collection_readers_and_writers_share_the_database() -> Result<(), Box<dyn Error>> {
    let path = temporary_database_path()?;
    let mut store = CollectionStore::open(&path)?;
    let initial = matched_collection("abrade", "Abrade", "DOM", "117")?;
    let updated = matched_collection_with_quantity("abrade", "Abrade", "DOM", "117", 2)?;
    store.replace_collection(&initial)?;

    let mut peer = rusqlite::Connection::open(&path)?;
    let snapshot = peer.transaction()?;
    let quantity = "SELECT quantity FROM collection_items";
    assert_eq!(
        snapshot.query_row(quantity, [], |row| row.get::<_, u32>(0))?,
        1
    );
    store.replace_collection(&updated)?;
    assert_eq!(
        snapshot.query_row(quantity, [], |row| row.get::<_, u32>(0))?,
        1
    );
    snapshot.commit()?;
    assert_eq!(peer.query_row(quantity, [], |row| row.get::<_, u32>(0))?, 2);

    let writer = peer.transaction_with_behavior(rusqlite::TransactionBehavior::Exclusive)?;
    writer.execute("UPDATE collection_items SET quantity = 3", [])?;
    assert_eq!(store.load_collection_with_references()?.0, updated);
    writer.commit()?;
    assert_eq!(
        store.load_collection_with_references()?.0.items()[0].quantity(),
        3
    );

    drop(peer);
    drop(store);
    fs::remove_file(path)?;
    Ok(())
}

#[test]
fn rematch_preserves_a_newer_import() -> Result<(), Box<dyn Error>> {
    let path = temporary_database_path()?;
    let mut importer = CollectionStore::open(&path)?;
    let original = matched_collection("abrade", "Abrade", "DOM", "117")?;
    let latest = matched_collection_with_quantity("abrade", "Abrade", "DOM", "117", 3)?;
    let rematched = matched_collection("corrected", "Abrade", "DOM", "117")?;
    let id = importer.create_collection("Ma collection", &original)?;
    let mut updater = importer.open_peer()?;
    let snapshot = updater.load_collection_by_id(id)?;
    importer.replace_collection_for(id, &latest)?;

    assert!(!updater.replace_collection_if_unchanged(id, &snapshot, &rematched)?);
    assert_eq!(updater.load_collection_by_id(id)?, latest);
    assert!(updater.replace_collection_if_unchanged(id, &latest, &rematched)?);
    assert_eq!(importer.load_collection_by_id(id)?, rematched);
    drop(updater);
    drop(importer);
    fs::remove_file(path)?;
    Ok(())
}

#[test]
fn col_009_manages_and_merges_selected_named_collections() -> Result<(), Box<dyn Error>> {
    let mut store = CollectionStore::in_memory()?;
    let own = matched_collection("abrade", "Abrade", "DOM", "117")?;
    let friend = matched_collection_with_quantity("abrade", "Abrade", "DOM", "117", 3)?;
    store.replace_collection(&own)?;

    let friend_id = store.create_collection("Collection de Léa", &friend)?;

    assert_eq!(store.load_collection()?.items()[0].quantity(), 4);
    assert_eq!(store.collections()?.len(), 2);
    assert_eq!(store.collections()?[0].name(), "Ma collection");
    assert!(store.collections()?[0].selected());
    assert_eq!(store.collections()?[1].total_quantity(), 3);

    store.set_collection_selected(friend_id, false)?;
    assert_eq!(store.load_collection()?.items()[0].quantity(), 1);

    store.rename_collection(friend_id, "Collection de Prawse")?;
    let replacement = matched_collection_with_quantity("abrade", "Abrade", "DOM", "117", 7)?;
    store.replace_collection_for(friend_id, &replacement)?;
    store.set_collection_selected(friend_id, true)?;

    assert_eq!(store.load_collection()?.items()[0].quantity(), 8);
    assert_eq!(
        store.load_collection_by_id(friend_id)?.items()[0].quantity(),
        7
    );
    assert_eq!(store.collections()?[1].name(), "Collection de Prawse");
    Ok(())
}

#[test]
fn col_009_rejects_blank_and_duplicate_collection_names() -> Result<(), Box<dyn Error>> {
    let mut store = CollectionStore::in_memory()?;
    let collection = matched_collection("abrade", "Abrade", "DOM", "117")?;

    assert!(store.create_collection("   ", &collection).is_err());
    store.replace_collection(&collection)?;
    assert!(
        store
            .create_collection("ma COLLECTION", &collection)
            .is_err()
    );
    Ok(())
}

#[test]
fn col_004_migrates_an_existing_v3_database_without_losing_collection_prices_or_diagnostics()
-> Result<(), Box<dyn Error>> {
    let path = temporary_database_path()?;
    let connection = rusqlite::Connection::open(&path)?;
    connection.execute_batch(
        "CREATE TABLE schema_migrations (
             version INTEGER PRIMARY KEY,
             applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
         );",
    )?;
    connection.execute_batch(include_str!("../migrations/0001_collection.up.sql"))?;
    connection.execute_batch(include_str!("../migrations/0002_catalog.up.sql"))?;
    connection.execute_batch(include_str!("../migrations/0003_prices.up.sql"))?;
    connection.execute(
        "INSERT INTO schema_migrations (version) VALUES (1), (2), (3)",
        [],
    )?;
    connection.execute(
        "INSERT INTO collection_items (position, uuid, quantity)
         VALUES (0, 'owned', 2)",
        [],
    )?;
    connection.execute(
        "INSERT INTO reference_prices (uuid, amount_cents, currency, as_of_date)
         VALUES ('owned', 125, 'EUR', '2026-11-18')",
        [],
    )?;
    connection.execute(
        "INSERT INTO unresolved_cards
         (position, name, set_code, collector_number, quantity, match_status)
         VALUES (0, 'Old diagnostic', 'TST', '7', 1, 'ambiguous')",
        [],
    )?;
    connection.execute(
        "INSERT INTO unresolved_candidates (unresolved_id, position, uuid)
         VALUES (1, 0, 'candidate')",
        [],
    )?;
    drop(connection);

    let store = CollectionStore::open(&path)?;
    let collection = store.load_collection()?;

    assert_eq!(store.collections()?.len(), 1);
    assert_eq!(store.collections()?[0].name(), "Ma collection");
    assert!(store.collections()?[0].selected());
    assert_eq!(store.collections()?[0].drive_url(), None);
    assert_eq!(collection.items().len(), 1);
    assert_eq!(collection.items()[0].uuid(), "owned");
    assert_eq!(collection.items()[0].finish(), CardFinish::Normal);
    assert_eq!(collection.items()[0].quantity(), 2);
    let prices = store.load_prices()?;
    assert_eq!(prices.len(), 1);
    assert_eq!(prices[0].finish(), CardFinish::Normal);
    assert_eq!(prices[0].amount_cents(), 125);
    assert_eq!(collection.unresolved().len(), 1);
    assert_eq!(collection.unresolved()[0].name(), "Old diagnostic");
    assert_eq!(collection.unresolved()[0].language(), None);
    assert_eq!(collection.unresolved()[0].printing(), None);
    assert!(matches!(
        collection.unresolved()[0].match_result(),
        dicomtg_core::MatchResult::Ambiguous { candidate_uuids }
            if candidate_uuids == &["candidate"]
    ));
    drop(store);
    fs::remove_file(path)?;
    Ok(())
}

fn diagnostic_collection() -> Result<CollectionSnapshot, Box<dyn Error>> {
    let csv = concat!(
        "Quantity,Card Name,Set Code,Card Number,Language,Printing\n",
        "2,Abrade,DOM,117,French,Normal\n",
        "1,Unknown Card,TST,404,French,Galaxy Foil\n",
        "1,Shared Name,TST,12,French,Galaxy Foil\n",
        "0,Invalid Quantity,TST,1,French,Normal\n",
    );
    let catalog = [
        CardCandidate::with_language("abrade", "Abrade", "DOM", "117", "French"),
        CardCandidate::with_language("shared-a", "Shared Name", "TST", "12", "French"),
        CardCandidate::with_language("shared-b", "Shared Name", "TST", "12", "French"),
    ];
    let report = import_dragonshield_csv(Cursor::new(csv))?;
    Ok(build_collection(report, &catalog)?)
}

fn matched_collection(
    uuid: &str,
    name: &str,
    set_code: &str,
    collector_number: &str,
) -> Result<CollectionSnapshot, Box<dyn Error>> {
    matched_collection_with_quantity(uuid, name, set_code, collector_number, 1)
}

fn matched_collection_with_quantity(
    uuid: &str,
    name: &str,
    set_code: &str,
    collector_number: &str,
    quantity: u32,
) -> Result<CollectionSnapshot, Box<dyn Error>> {
    let csv = format!(
        "Quantity,Card Name,Set Code,Card Number\n{quantity},{name},{set_code},{collector_number}\n"
    );
    let catalog = [CardCandidate::new(uuid, name, set_code, collector_number)];
    let report = import_dragonshield_csv(Cursor::new(csv))?;
    Ok(build_collection(report, &catalog)?)
}

fn temporary_database_path() -> Result<PathBuf, Box<dyn Error>> {
    let unique = SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos();
    Ok(std::env::temp_dir().join(format!("dicomtg-{}-{unique}.sqlite", std::process::id())))
}
