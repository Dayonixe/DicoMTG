use serde::Serialize;

use crate::{Deck, LocalizedCardNames, SavedDeck};

use super::{CollectionStore, OptionalExtension, StorageError, params};
use super::game_localization::localized_search_name;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeckCardInfo {
    uuid: String,
    scryfall_id: Option<String>,
    has_back_face: bool,
    name: String,
    set_code: String,
    collector_number: String,
    mana_value: f64,
    type_line: String,
    rules_text: Option<String>,
    rarity: String,
    colors: Vec<String>,
    color_identity: Vec<String>,
    keywords: Vec<String>,
    mana_cost: Option<String>,
    power: Option<String>,
    toughness: Option<String>,
    types: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    requested_name: Option<String>,
    #[serde(skip_serializing_if = "LocalizedCardNames::is_empty")]
    localized_names: LocalizedCardNames,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DeckCollection {
    id: i64,
    name: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DeckHolding {
    collection_id: i64,
    name: String,
    quantity: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeckWorkspace {
    collections: Vec<DeckCollection>,
    holdings: Vec<DeckHolding>,
    candidates: Vec<DeckCardInfo>,
}

// Join facets by card UUID before partitioning them by kind.
const CARD_DETAILS: &str = "
    SELECT card.name, card.set_code, card.collector_number, card.mana_value,
           card.type_line, card.rules_text, card.rarity,
           group_concat(facet.value, char(31) ORDER BY facet.position) FILTER (WHERE facet.kind = 'color'),
           group_concat(facet.value, char(31) ORDER BY facet.position) FILTER (WHERE facet.kind = 'color_identity'),
           group_concat(facet.value, char(31) ORDER BY facet.position) FILTER (WHERE facet.kind = 'keyword'),
           card.uuid, card.scryfall_id, card.has_back_face, card.mana_cost, card.power, card.toughness,
           group_concat(facet.value, char(31) ORDER BY facet.position) FILTER (WHERE facet.kind = 'type'),
           candidates.requested_name
    FROM candidates
    CROSS JOIN catalog_cards card ON card.uuid = candidates.uuid
    LEFT JOIN catalog_facets facet ON facet.card_uuid = card.uuid
    GROUP BY card.uuid, candidates.requested_name";

// MTGJSON art-series entries are token records with type 'Card' in A-prefixed sets.
const DECK_SEARCH_INDEX: &str = "
    CREATE VIRTUAL TABLE IF NOT EXISTS temp.deck_search USING fts5(
        card_name UNINDEXED, english_name, translated_names, uuid UNINDEXED,
        deck_uuid UNINDEXED, commander_uuid UNINDEXED, tokenize='trigram case_sensitive 1', detail='none'
    );
    DELETE FROM temp.deck_search;
    WITH eligible AS (
        SELECT name, MIN(uuid) AS uuid,
            MIN(CASE WHEN rarity <> 'token' THEN uuid END) AS deck_uuid,
            MIN(CASE WHEN rarity <> 'token' AND (
                (instr(type_line, 'Legendary') > 0 AND instr(type_line, 'Creature') > 0)
                OR instr(lower(rules_text), 'can be your commander') > 0
            ) THEN uuid END) AS commander_uuid
        FROM catalog_cards
        WHERE NOT (rarity = 'token' AND type_line = 'Card' AND set_code LIKE 'A%')
        GROUP BY name COLLATE NOCASE
    ), translated AS (
        SELECT card_name, json_group_array(search_name) AS names
        FROM localized_card_names GROUP BY card_name COLLATE NOCASE
    )
    INSERT INTO temp.deck_search(card_name, english_name, translated_names, uuid, deck_uuid, commander_uuid)
    SELECT eligible.name, lower(eligible.name), COALESCE(translated.names, '[]'),
           eligible.uuid, eligible.deck_uuid, eligible.commander_uuid
    FROM eligible LEFT JOIN translated ON translated.card_name COLLATE NOCASE = eligible.name";

const INDEXED_CARD_CANDIDATES: &str = "
    WITH matches AS (
        SELECT card_name, uuid, deck_uuid, commander_uuid,
               CASE WHEN ?3 = 0 AND english_name = ?1 THEN 0
                    ELSE NULLIF(instr(english_name, ?1), 0) END AS match_position
        FROM temp.deck_search WHERE english_name GLOB ?4
        UNION ALL
        SELECT card_name, uuid, deck_uuid, commander_uuid,
               (SELECT MIN(CASE WHEN ?3 = 0 AND value = ?2 THEN 0
                                ELSE NULLIF(instr(value, ?2), 0) END)
                FROM json_each(translated_names))
        FROM temp.deck_search WHERE translated_names GLOB ?5
    ), eligible AS (
        SELECT card_name, CASE ?3 WHEN 0 THEN uuid WHEN 1 THEN deck_uuid ELSE commander_uuid END AS uuid,
               match_position
        FROM matches WHERE match_position IS NOT NULL
    ), candidates AS (
        SELECT uuid, NULL AS requested_name, MIN(match_position) AS match_position
        FROM eligible WHERE uuid IS NOT NULL
        GROUP BY card_name COLLATE NOCASE
        ORDER BY match_position, card_name COLLATE NOCASE LIMIT 24
    )";

const CARD_NAME_MATCHES: &str = "
    WITH matches(name, match_position) AS (
        SELECT card_name, MIN(CASE WHEN ?3 AND search_name = ?2 THEN 0 ELSE instr(search_name, ?2) END)
        FROM localized_card_names WHERE instr(search_name, ?2) > 0 GROUP BY card_name
        UNION ALL
        SELECT name, CASE WHEN ?3 AND lower(name) = ?1 THEN 0 ELSE instr(lower(name), ?1) END
        FROM catalog_cards
        WHERE instr(lower(name), ?1) > 0 GROUP BY name COLLATE NOCASE
    ), ranked AS (
        SELECT name, MIN(match_position) AS match_position FROM matches GROUP BY name COLLATE NOCASE
    )";

const DECK_CANDIDATES: &str = "
    , candidates AS (
        SELECT MIN(card.uuid) AS uuid, NULL AS requested_name, ranked.match_position
        FROM ranked CROSS JOIN catalog_cards card ON card.name COLLATE NOCASE = ranked.name
        WHERE card.rarity <> 'token'
          AND (NOT ?4 OR (instr(card.type_line, 'Legendary') > 0
                         AND instr(card.type_line, 'Creature') > 0)
                   OR instr(lower(card.rules_text), 'can be your commander') > 0)
        GROUP BY card.name COLLATE NOCASE
        ORDER BY ranked.match_position, card.name COLLATE NOCASE LIMIT 24
    )";

// Keep the full sorted stream so missing and art-only names do not consume the limit.
// The unbounded LIMIT clauses keep SQLite from flattening the ordered lookups.
const CATALOG_CANDIDATES: &str = "
    , ordered AS (
        SELECT name, match_position
        FROM ranked
        ORDER BY match_position, name COLLATE NOCASE LIMIT -1
    ), searchable_printings AS (
        SELECT (SELECT MIN(uuid) FROM catalog_cards
                WHERE catalog_cards.name COLLATE NOCASE = ordered.name
                  AND NOT (rarity = 'token' AND type_line = 'Card' AND set_code LIKE 'A%')) AS uuid,
               match_position
        FROM ordered LIMIT -1
    ), candidates AS (
        SELECT uuid, NULL AS requested_name, match_position
        FROM searchable_printings WHERE uuid IS NOT NULL LIMIT 24
    )";

fn deck_search_revision(connection: &rusqlite::Connection) -> rusqlite::Result<i64> {
    connection.query_row("SELECT revision FROM deck_search_revision WHERE singleton = 1", [], |row| row.get(0))
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum CardSearch {
    Catalog = 0,
    Deck = 1,
    Commander = 2,
}

fn substring_pattern(search: &str) -> String {
    let mut pattern = String::with_capacity(search.len() + 2);
    pattern.push('*');
    for letter in search.chars() {
        match letter {
            '*' => pattern.push_str("[*]"),
            '?' => pattern.push_str("[?]"),
            '[' => pattern.push_str("[[]"),
            _ => pattern.push(letter),
        }
    }
    pattern.push('*');
    pattern
}

fn read_card(row: &rusqlite::Row<'_>) -> rusqlite::Result<DeckCardInfo> {
    let list = |index| -> rusqlite::Result<Vec<String>> {
        let value: Option<String> = row.get(index)?;
        Ok(value.map_or_else(Vec::new, |text| {
            text.split('\x1f').map(str::to_owned).collect()
        }))
    };
    Ok(DeckCardInfo {
        name: row.get(0)?,
        set_code: row.get(1)?,
        collector_number: row.get(2)?,
        mana_value: row.get(3)?,
        type_line: row.get(4)?,
        rules_text: row.get(5)?,
        rarity: row.get(6)?,
        colors: list(7)?,
        color_identity: list(8)?,
        keywords: list(9)?,
        uuid: row.get(10)?,
        scryfall_id: row.get(11)?,
        has_back_face: row.get(12)?,
        mana_cost: row.get(13)?,
        power: row.get(14)?,
        toughness: row.get(15)?,
        types: list(16)?,
        requested_name: row.get(17)?,
        localized_names: LocalizedCardNames::new(),
    })
}

fn deck_data_error(error: serde_json::Error) -> StorageError {
    StorageError::InvalidData(error.to_string())
}

impl CollectionStore {
    pub fn card_search_index_current(&self) -> Result<bool, StorageError> {
        let Some(revision) = self.deck_search_index_revision.get() else {
            return Ok(false);
        };
        Ok(revision == deck_search_revision(&self.connection)?)
    }

    /// Populate a connection-local index from a committed snapshot; only TEMP tables are written.
    pub fn prepare_deck_search(&self) -> Result<(), StorageError> {
        let transaction = self.connection.unchecked_transaction()?;
        let revision = deck_search_revision(&transaction)?;
        if self.deck_search_index_revision.get() != Some(revision) {
            transaction.execute_batch(DECK_SEARCH_INDEX)?;
        }
        transaction.commit()?;
        self.deck_search_index_revision.set(Some(revision));
        Ok(())
    }

    fn add_deck_card_localizations(&self, cards: &mut [DeckCardInfo]) -> Result<(), StorageError> {
        let localizations = self.localized_card_names(cards.iter().map(|card| card.name.as_str()))?;
        for card in cards {
            if let Some(names) = localizations.get(&card.name) {
                card.localized_names.clone_from(names);
            }
        }
        Ok(())
    }

    pub fn list_saved_decks(&self) -> Result<Vec<SavedDeck>, StorageError> {
        self.connection
            .prepare_cached("SELECT id, revision, document FROM decks ORDER BY id")?
            .query_map([], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })?
            .map(|row| -> Result<SavedDeck, StorageError> {
                let (id, revision, document) = row?;
                Ok(SavedDeck {
                    id,
                    revision,
                    deck: serde_json::from_str(&document).map_err(deck_data_error)?,
                })
            })
            .collect()
    }

    pub fn load_deck_workspace(&self) -> Result<DeckWorkspace, StorageError> {
        let transaction = self.connection.unchecked_transaction()?;
        let collections = transaction
            .prepare("SELECT id, name FROM collections ORDER BY id")?
            .query_map([], |row| {
                Ok(DeckCollection {
                    id: row.get(0)?,
                    name: row.get(1)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        let holdings = transaction
            .prepare(
                "SELECT collection_id, name, SUM(quantity) FROM (
                SELECT item.collection_id, card.name, item.quantity
                FROM collection_items item JOIN catalog_cards card ON card.uuid = item.uuid
                UNION ALL
                SELECT collection_id, name, quantity FROM unresolved_cards
            ) GROUP BY collection_id, name COLLATE NOCASE",
            )?
            .query_map([], |row| {
                Ok(DeckHolding {
                    collection_id: row.get(0)?,
                    name: row.get(1)?,
                    quantity: row.get(2)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        // Drive the catalog lookup from the owned UUIDs.
        let mut candidates = transaction.prepare(&format!(
            "WITH owned AS (
                SELECT uuid FROM collection_items
                UNION SELECT uuid FROM catalog_cards
                WHERE name COLLATE NOCASE IN ('Plains', 'Island', 'Swamp', 'Mountain', 'Forest', 'Wastes')
            ), candidates AS (
                SELECT MIN(card.uuid) AS uuid, NULL AS requested_name
                FROM owned CROSS JOIN catalog_cards card ON card.uuid = owned.uuid
                WHERE card.rarity <> 'token'
                GROUP BY card.name COLLATE NOCASE
            ) {CARD_DETAILS} ORDER BY card.name COLLATE NOCASE",
        ))?
            .query_map([], read_card)?
            .collect::<Result<Vec<_>, _>>()?;
        transaction.commit()?;
        self.add_deck_card_localizations(&mut candidates)?;
        Ok(DeckWorkspace {
            collections,
            holdings,
            candidates,
        })
    }

    pub fn find_deck_cards(
        &self,
        search: &str,
        names: &[String],
        commander: bool,
    ) -> Result<Vec<DeckCardInfo>, StorageError> {
        let search = search.trim();
        if search.is_empty() {
            if names.is_empty() {
                return Ok(Vec::new());
            }
            let names = serde_json::to_string(names).map_err(deck_data_error)?;
            // Indexed prefix bounds cover every printing whose name starts with the supplied front face.
            // Some printings repeat the complete name. Ignore that repetition when detecting ambiguity.
            let sql = format!(
                "WITH requested(name) AS (SELECT DISTINCT value FROM json_each(?1)),
                 exact AS (
                   SELECT MIN(card.uuid) AS uuid, requested.name AS requested_name
                   FROM requested JOIN catalog_cards card ON card.name COLLATE NOCASE = requested.name
                   WHERE card.rarity <> 'token' GROUP BY requested.name COLLATE NOCASE
                 ), face_matches AS (
                   SELECT MIN(card.uuid) AS uuid, requested.name AS requested_name, card.name
                   FROM requested JOIN catalog_cards card
                     ON card.name COLLATE NOCASE >= (requested.name || ' // ')
                    AND card.name COLLATE NOCASE < (requested.name || ' //!')
                   WHERE card.rarity <> 'token' AND NOT EXISTS (
                     SELECT 1 FROM exact WHERE requested_name COLLATE NOCASE = requested.name
                   )
                   GROUP BY requested.name COLLATE NOCASE, card.name COLLATE NOCASE
                 ), candidates AS (
                   SELECT * FROM exact
                   UNION ALL
                   SELECT MIN(face.uuid), face.requested_name
                   FROM face_matches face
                   WHERE NOT EXISTS (
                     SELECT 1 FROM face_matches base
                     WHERE base.requested_name COLLATE NOCASE = face.requested_name
                       AND face.name COLLATE NOCASE = (base.name || ' // ' || base.name)
                   )
                   GROUP BY face.requested_name COLLATE NOCASE
                   HAVING COUNT(*) = 1
                 ) {CARD_DETAILS}",
            );
            let mut statement = self.connection.prepare_cached(&sql)?;
            let mut cards = statement
                .query_map([names], read_card)?
                .collect::<Result<Vec<_>, _>>()?;
            self.add_deck_card_localizations(&mut cards)?;
            return Ok(cards);
        }
        if search.chars().count() < 2 {
            return Ok(Vec::new());
        }
        let scope = if commander { CardSearch::Commander } else { CardSearch::Deck };
        self.find_cards_by_search(search, scope)
    }

    pub fn find_catalog_cards(&self, search: &str) -> Result<Vec<DeckCardInfo>, StorageError> {
        let search = search.trim();
        if search.is_empty() {
            return Ok(Vec::new());
        }
        self.find_cards_by_search(search, CardSearch::Catalog)
    }

    fn find_cards_by_search(
        &self,
        search: &str,
        scope: CardSearch,
    ) -> Result<Vec<DeckCardInfo>, StorageError> {
        let transaction = self.connection.unchecked_transaction()?;
        let indexed = search.chars().take(3).count() == 3
            && !search.contains('\0')
            && self.card_search_index_current()?;
        let (matches, candidate_query) = match (indexed, scope) {
            (true, _) => ("", INDEXED_CARD_CANDIDATES),
            (false, CardSearch::Catalog) => (CARD_NAME_MATCHES, CATALOG_CANDIDATES),
            (false, _) => (CARD_NAME_MATCHES, DECK_CANDIDATES),
        };
        let english = search.to_lowercase();
        let localized = localized_search_name(search);
        let mut cards = {
            let mut stmt = transaction.prepare_cached(&format!(
                "{matches} {candidate_query} {CARD_DETAILS} ORDER BY candidates.match_position, card.name COLLATE NOCASE",
            ))?;
            let rows = if indexed {
                // The indexed text includes JSON escapes. Rank against the individual decoded names.
                let encoded = serde_json::to_string(&localized).map_err(deck_data_error)?;
                let translated_pattern = substring_pattern(&encoded[1..encoded.len() - 1]);
                stmt.query_map(params![english, localized, scope as u8, substring_pattern(&english), translated_pattern], read_card)?
            } else if scope == CardSearch::Catalog {
                stmt.query_map(params![english, localized, true], read_card)?
            } else {
                stmt.query_map(params![english, localized, false, scope == CardSearch::Commander], read_card)?
            };
            rows.collect::<Result<Vec<_>, _>>()?
        };
        self.add_deck_card_localizations(&mut cards)?;
        transaction.commit()?;
        Ok(cards)
    }

    pub fn save_deck(
        &mut self,
        current: Option<(i64, i64)>,
        mut deck: Deck,
    ) -> Result<SavedDeck, StorageError> {
        deck.validate().map_err(StorageError::InvalidData)?;
        let document = serde_json::to_string(&deck).map_err(deck_data_error)?;
        let (_writer, transaction) = self.begin_write()?;
        let (id, revision) = if let Some((id, revision)) = current {
            let revision = transaction
                .query_row(
                    "UPDATE decks SET document = ?1, revision = revision + 1
                 WHERE id = ?2 AND revision = ?3 RETURNING revision",
                    params![document, id, revision],
                    |row| row.get(0),
                )
                .optional()?
                .ok_or_else(deck_changed)?;
            (id, revision)
        } else {
            transaction.execute("INSERT INTO decks (document) VALUES (?1)", [document])?;
            (transaction.last_insert_rowid(), 1)
        };
        transaction.commit()?;
        Ok(SavedDeck { id, revision, deck })
    }

    pub fn delete_deck(&mut self, id: i64, revision: i64) -> Result<(), StorageError> {
        let (_writer, transaction) = self.begin_write()?;
        if transaction.execute(
            "DELETE FROM decks WHERE id = ?1 AND revision = ?2",
            [id, revision],
        )? == 0
        {
            return Err(deck_changed());
        }
        transaction.commit()?;
        Ok(())
    }
}

fn deck_changed() -> StorageError {
    StorageError::InvalidData(
        "Ce deck a été modifié ou supprimé. Rechargez la page Deck avant de continuer.".to_owned(),
    )
}
