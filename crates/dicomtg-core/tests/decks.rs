use std::{error::Error, io::Cursor};

use dicomtg_core::{
    CollectionStore, DeckFormat, build_collection, import_collection_csv, import_decks_csv,
    import_deck_text, import_mtgjson_cards_csv,
};

#[test]
fn imports_pasted_decklists_with_or_without_printings() -> Result<(), Box<dyn Error>> {
    let with_printings = import_deck_text(
        concat!(
            "\u{feff}1 Bloodthirsty Conqueror (PFDN) 58p\r\n",
            "1 Graveshifter (PLST) MOC-251\r\n",
            "1 Scavenger Regent / Exude Toxin (TDM) 90\r\n",
            "25 Swamp (SCD) 344\r\n\r\nSIDEBOARD:\r\n",
            "1 Burglar Rat (J22) 384",
        ),
        "Test",
    )?;
    assert_eq!(with_printings.name, "Test");
    assert_eq!(with_printings.format, DeckFormat::Freeform);
    assert_eq!(with_printings.cards[0].set_code, "PFDN");
    assert_eq!(with_printings.cards[0].collector_number, "58p");
    assert_eq!(with_printings.cards[1].collector_number, "MOC-251");
    assert_eq!(with_printings.cards[2].name, "Scavenger Regent // Exude Toxin");
    assert_eq!(with_printings.cards[3].quantity, 25);
    assert_eq!(with_printings.cards[4].board, "sideboard");
    assert_eq!(with_printings.cards[4].collector_number, "384");

    let names_only = import_deck_text(
        "1 Unholy Annex/Ritual Chamber\n1 Scavenger Regent\n\nSIDEBOARD:\n1 Alchemist's Assistant",
        "Test",
    )?;
    assert_eq!(names_only.cards[0].name, "Unholy Annex // Ritual Chamber");
    assert!(names_only.cards[0].set_code.is_empty());
    assert!(names_only.cards[0].collector_number.is_empty());
    assert_eq!(names_only.cards[1].name, "Scavenger Regent");
    assert_eq!(names_only.cards[2].name, "Alchemist's Assistant");
    assert_eq!(names_only.cards[2].board, "sideboard");
    assert!(
        import_deck_text("1 Swamp\n\nSIDEBOARD:\n0 Duress", "Test")
            .unwrap_err()
            .contains("ligne 4")
    );
    assert!(import_deck_text("SIDEBOARD:", "Test").is_err());
    Ok(())
}

#[test]
fn imports_the_two_deck_exports_and_preserves_sorted_sections() -> Result<(), Box<dyn Error>> {
    let dragonshield = import_decks_csv(
        "\u{feff}\"sep=,\"\r\nCard Type,Quantity,Card Name,Mana Cost,Min Price (MARKET)\r\ncreature,1,\"Healer's Hawk\",{W},0.17\r\nland,10,Forest,,0.09",
        "Deck DragonShield.csv",
    )?;
    assert_eq!(dragonshield[0].name, "Deck DragonShield");
    assert_eq!(dragonshield[0].format, DeckFormat::Freeform);
    assert_eq!(dragonshield[0].cards[1].quantity, 10);
    assert_eq!(dragonshield[0].cards[1].card_type, "land");
    assert!(dragonshield[0].cards[0].set_code.is_empty());

    let sorted = import_decks_csv(
        concat!(
            "\"sep=,\"\nList Type,List Name,Collection,Format,Board,Quantity,Card Name,Set Code,Card Number,Printing,Language\n",
            "Folder,MyCard,mtg,,,15,Abrade,DSK,149,Normal,fr\n",
            "Deck,Faldorn,mtg,mtg_commander,Commander,1,\"Faldorn, Dread Wolf Herald\",clb,647,Foil,\n",
            "Deck,Faldorn,mtg,mtg_commander,Main Deck,1,Abrade,DSK,149,Normal,fr\n",
            "Deck,Faldorn,mtg,mtg_commander,Sideboard,1,Forest,DSK,272,Normal,\n",
            "Deck,Kaito,mtg,mtg_standard,Main Deck,1,Island,DSK,270,Normal,\n",
            "Deck,Faldorn,pokemon,,,1,Pikachu,SV,001,Normal,\n",
        ),
        "export_sorted.csv",
    )?;
    assert_eq!(
        sorted
            .iter()
            .map(|deck| deck.name.as_str())
            .collect::<Vec<_>>(),
        ["Faldorn", "Kaito"]
    );
    assert_eq!(sorted[0].format, DeckFormat::Commander);
    assert_eq!(
        sorted[0]
            .cards
            .iter()
            .map(|card| card.board.as_str())
            .collect::<Vec<_>>(),
        ["commander", "main", "sideboard"]
    );
    assert_eq!(sorted[0].cards[0].set_code, "CLB");
    assert_eq!(sorted[0].cards[0].printing, "Foil");
    assert_eq!(sorted[0].cards[1].language, "fr");
    Ok(())
}

#[test]
fn searches_magic_catalog_without_a_collection() -> Result<(), Box<dyn Error>> {
    let mut store = CollectionStore::in_memory()?;
    let catalog = import_mtgjson_cards_csv(concat!(
        "colorIdentity,colors,finishes,keywords,language,manaCost,manaValue,name,number,power,rarity,setCode,text,toughness,type,types,uuid\n",
        "R,R,nonfoil,,English,{R},2.0,Abrade,1,,common,TST,Destroy target artifact,,Instant,Instant,abrade\n",
        "R,R,nonfoil,,English,{R},2.0,Abrade,2,,uncommon,TST,Destroy target artifact,,Instant,Instant,abrade-2\n",
        "G,G,nonfoil,,English,,0.0,Wurm,3,5,token,TTST,,5,Token Creature — Wurm,Token|Creature,wurm\n",
    ).as_bytes())?;
    store.replace_catalog(&catalog)?;

    let cards = serde_json::to_value(store.find_catalog_cards("abr")?)?;
    assert_eq!(cards.as_array().unwrap().len(), 1);
    assert_eq!(cards[0]["name"], "Abrade");
    assert_eq!(cards[0]["rulesText"], "Destroy target artifact");
    let wurm = serde_json::to_value(store.find_catalog_cards("wurm")?)?;
    assert_eq!(wurm.as_array().unwrap().len(), 1);
    store.prepare_deck_search()?;
    assert!(store.card_search_index_current()?);
    assert_eq!(serde_json::to_value(store.find_catalog_cards("abr")?)?, cards);
    assert_eq!(serde_json::to_value(store.find_catalog_cards("wurm")?)?, wurm);
    assert!(store.find_deck_cards("wurm", &[], false)?.is_empty());
    assert!(store.find_catalog_cards("pikachu")?.is_empty());
    assert!(store.find_catalog_cards(" ")?.is_empty());
    Ok(())
}

#[test]
fn card_detail_search_excludes_art_series_with_or_without_the_index() -> Result<(), Box<dyn Error>> {
    let mut store = CollectionStore::in_memory()?;
    let catalog = import_mtgjson_cards_csv(concat!(
        "colorIdentity,colors,finishes,keywords,language,manaCost,manaValue,name,number,power,rarity,setCode,text,toughness,type,types,uuid\n",
        "GU,U,nonfoil,,English,{U},1.0,Elusive Otter // Grove's Bounty,225,1,rare,WOE,,1,Creature — Otter,Creature,otter\n",
        ",,nonfoil,,English,,0.0,Elusive Otter // Elusive Otter,37,,token,AWOE,,,Card,Card,otter-art\n",
        ",,nonfoil,,English,,0.0,Day // Night,19,,token,TMID,,,Card,Card,day-night\n",
    ).as_bytes())?;
    store.replace_catalog(&catalog)?;

    let assert_results = || -> Result<(), Box<dyn Error>> {
        for search in ["Elusive Otter", "El"] {
            let results = serde_json::to_value(store.find_catalog_cards(search)?)?;
            assert_eq!(results.as_array().unwrap().len(), 1, "{search}");
            assert_eq!(results[0]["name"], "Elusive Otter // Grove's Bounty");
        }
        assert!(store.find_catalog_cards("Elusive Otter // Elusive Otter")?.is_empty());
        assert_eq!(store.find_catalog_cards("Day // Night")?.len(), 1);
        Ok(())
    };
    assert_results()?;
    store.prepare_deck_search()?;
    assert_results()?;
    Ok(())
}

#[test]
fn edits_decks_atomically_and_lists_stock_from_all_collections() -> Result<(), Box<dyn Error>> {
    let mut store = CollectionStore::in_memory()?;
    let catalog = import_mtgjson_cards_csv(Cursor::new(concat!(
        "colorIdentity,colors,finishes,keywords,language,manaCost,manaValue,name,number,power,rarity,setCode,text,toughness,type,types,uuid\n",
        "R,R,nonfoil,,English,{R},2.0,Abrade,1,,common,TST,Destroy target artifact,,Instant,Instant,abrade\n",
    )))?;
    store.replace_catalog(&catalog)?;
    let report = import_collection_csv(
        "Quantity,Card Name,Set Code,Card Number\n2,Abrade,TST,1".as_bytes(),
    )?;
    let candidates = catalog
        .cards()
        .iter()
        .map(|card| card.matching_candidate())
        .collect::<Vec<_>>();
    let inventory = build_collection(report, &candidates)?;
    let id = store.create_collection("Ma collection", &inventory)?;
    store.set_collection_selected(id, false)?;
    let stock = serde_json::to_value(store.load_deck_workspace()?)?;
    assert_eq!(stock["holdings"][0]["quantity"], 2);
    assert_eq!(stock["candidates"][0]["colorIdentity"][0], "R");
    assert_eq!(store.find_deck_cards("abr", &[], false)?.len(), 1);
    assert!(store.find_deck_cards("abr", &[], true)?.is_empty());
    assert_eq!(
        store
            .find_deck_cards("", &["Abrade".to_owned()], false)?
            .len(),
        1
    );

    let original =
        import_decks_csv("Quantity,Card Name,Card Type\n1,Abrade,instant", "Test.csv")?.remove(0);
    let saved = store.save_deck(None, original.clone())?;
    let mut replacement = original.clone();
    replacement.cards[0].quantity = 2;
    let next = store.save_deck(Some((saved.id, saved.revision)), replacement)?;
    assert!(
        store
            .save_deck(Some((saved.id, saved.revision)), original)
            .is_err()
    );
    assert!(store.delete_deck(saved.id, saved.revision).is_err());
    let saved_decks = serde_json::to_value(store.list_saved_decks()?)?;
    assert_eq!(saved_decks[0]["cards"][0]["quantity"], 2);
    store.delete_deck(next.id, next.revision)?;
    assert!(store.list_saved_decks()?.is_empty());
    Ok(())
}

#[test]
fn finds_unique_front_face_aliases_without_guessing_ambiguous_names() -> Result<(), Box<dyn Error>>
{
    let mut store = CollectionStore::in_memory()?;
    let catalog = import_mtgjson_cards_csv(Cursor::new(concat!(
        "colorIdentity,colors,finishes,keywords,language,manaCost,manaValue,name,number,power,rarity,setCode,text,toughness,type,types,uuid\n",
        "U,U,nonfoil,,English,{2}{U},3.0,Behold the Unspeakable // Vision of the Unspeakable,48,,uncommon,NEO,,,Enchantment,Enchantment,behold\n",
        "B,B,nonfoil,,English,{1}{B},2.0,Life of Toshiro Umezawa // Memory of Toshiro,108,,uncommon,NEO,,,Enchantment,Enchantment,life\n",
        "B,B,nonfoil,,English,{3}{B},4.0,Scavenger Regent // Exude Toxin,90,4,rare,TDM,,4,Creature,Creature,scavenger-regular\n",
        "B,B,nonfoil,,English,{3}{B},4.0,Scavenger Regent // Exude Toxin // Scavenger Regent // Exude Toxin,379,4,rare,TDM,,4,Creature,Creature,scavenger-extended\n",
        ",,nonfoil,,English,,0.0,Scavenger Regent // Scavenger Regent,45,,token,ATDM,,,Card,Card,scavenger-art\n",
        "U,U,nonfoil,,English,{1}{U},2.0,Riddle // First,1,,common,TST,,,Creature,Creature,riddle1\n",
        "U,U,nonfoil,,English,{1}{U},2.0,Riddle // Second,2,,common,TST,,,Creature,Creature,riddle2\n",
    )))?;
    store.replace_catalog(&catalog)?;
    let names = [
        "behold the unspeakable",
        "Life of Toshiro Umezawa",
        "Scavenger Regent",
        "Riddle",
    ]
    .map(str::to_owned);
    let cards = serde_json::to_value(store.find_deck_cards("", &names, false)?)?;
    let cards = cards.as_array().unwrap();
    assert_eq!(cards.len(), 3);
    assert!(cards.iter().any(|card| {
        card["name"] == "Behold the Unspeakable // Vision of the Unspeakable"
            && card["requestedName"] == "behold the unspeakable"
            && card["collectorNumber"] == "48"
    }));
    assert!(cards.iter().any(|card| {
        card["name"] == "Life of Toshiro Umezawa // Memory of Toshiro"
            && card["requestedName"] == "Life of Toshiro Umezawa"
    }));
    assert!(cards.iter().any(|card| {
        card["name"] == "Scavenger Regent // Exude Toxin"
            && card["requestedName"] == "Scavenger Regent"
            && card["collectorNumber"] == "90"
    }));
    Ok(())
}
