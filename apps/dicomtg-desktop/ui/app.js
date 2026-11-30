import {
  cardImageUrl,
  distributionLabel,
  formatBytes,
  formatCount,
  formatCurrency,
  formatDiagnosticsSummary,
  finishLabel,
  formatImportSummary,
  formatList,
  formatOptionalText,
  formatPercent,
  formatReferenceUpdate,
  statusLabel,
} from "./formatters.js";
import {
  chartColor,
  donutSegmentsFor,
  filterFacetItems,
  filterOverviewItems,
  filterTypeItems,
  typeAnalysisFromCards,
  mostExpensiveOverviewItem,
  nextChartSelection,
  overviewDistribution,
  overviewDistributionFromTotals,
  overviewMetrics,
  orderedManaEntries,
  selectableTypeEntries,
} from "./charts.js";
import {
  cardNameSuggestions,
  findCardsByName,
  groupCardPrintings,
  groupCardVariants,
} from "./card-search.js";
import { cardSubtypes, filterCollectionCards } from "./card-filters.js";
import {
  CARD_LANGUAGES, cardLanguage, compareLocalized, displayedCardName, displayedSetName,
  setCardLanguage, setGameLocalizations,
} from "./game-localization.js";
import { PAGE_IDS, pageFromHash } from "./navigation.js";
import { cardsTableCsv } from "./csv-export.js";
import {
  COLLECTION_ROW_HEIGHT,
  DEFAULT_CARD_SORT,
  nextCardSort,
  sortCards,
  visibleCardRows,
} from "./sorting.js";
import { manaSymbolParts } from "./mana-symbols.js";
import { calculateBasicLands, DECK_COLOR_CODES } from "./deck-builder.js";
import { createDeckWorkspace } from "./deck-workspace.js";
import { deckCardKey } from "./deck-assistant.js";
import { setupAppUpdater } from "./app-updater.js";
import {
  countText, initializeInterfaceLanguage, refreshInterfaceLanguage, setUiAttribute, setUiText, t,
} from "./interface-language.js";

const form = document.querySelector("#filters");
const collectionSearch = document.querySelector("#search");
const cardColorMode = document.querySelector("#filter-card-color-mode");
const exactCardColors = document.querySelector("#card-colors-exact");
const exactCardColorsLabel = document.querySelector("#card-colors-exact-label");
const cardFiltersAdvanced = document.querySelector("#card-filters-advanced");
const cardTypeFilter = document.querySelector("#filter-card-type");
const cardSubtypeSuggestions = document.querySelector("#filter-card-subtypes");
const cardFiltersCatalogStatus = document.querySelector("#card-filters-catalog-status");
const cardNameSuggestionsList = document.querySelector("#card-name-suggestions");
const cardDetailSearchForm = document.querySelector("#card-detail-search-form");
const cardDetailSearch = document.querySelector("#card-detail-search");
const cardDetailSuggestionsList = document.querySelector(
  "#card-detail-suggestions",
);
const cardDetailSearchError = document.querySelector("#card-detail-search-error");
const submitButton = document.querySelector("#apply-filters");
const importForm = document.querySelector("#collection-import");
const importTitle = document.querySelector("#import-title");
const importButton = document.querySelector("#import-collection");
const collectionNameInput = document.querySelector("#collection-name");
const fileInput = document.querySelector("#collection-file");
const collectionUrlInput = document.querySelector("#collection-url");
const collectionDropZone = document.querySelector("#collection-drop-zone");
const collectionFileStatus = document.querySelector("#collection-file-status");
const cancelCollectionUpdateButton = document.querySelector(
  "#cancel-collection-update",
);
const importError = document.querySelector("#collection-import-error");
const importResult = document.querySelector("#import-result");
const importSummary = document.querySelector("#import-summary");
const importIssues = document.querySelector("#import-issues");
const importIssueList = document.querySelector("#import-issue-list");
const managedCollectionsList = document.querySelector("#managed-collections");
const managedCollectionsStatus = document.querySelector(
  "#managed-collections-status",
);
const managedCollectionsError = document.querySelector(
  "#managed-collections-error",
);
const referenceButton = document.querySelector("#update-reference-data");
const referenceError = document.querySelector("#reference-error");
const referenceResult = document.querySelector("#reference-result");
const imageCacheUsage = document.querySelector("#image-cache-usage");
const imageCacheProgress = document.querySelector("#image-cache-progress");
const imageCacheError = document.querySelector("#image-cache-error");
const clearImageCacheButton = document.querySelector("#clear-image-cache");
const catalogStatus = document.querySelector("#catalog-status");
const priceStatus = document.querySelector("#price-status");
const diagnosticsSummary = document.querySelector("#diagnostics-summary");
const invalidCount = document.querySelector("#invalid-count");
const unresolvedCount = document.querySelector("#unresolved-count");
const invalidDiagnostics = document.querySelector("#invalid-diagnostics");
const unresolvedDiagnostics = document.querySelector("#unresolved-diagnostics");
const statusRegion = document.querySelector("#load-status");
const errorRegion = document.querySelector("#load-error");
const rows = document.querySelector("#collection-rows");
const cardDetailEmpty = document.querySelector("#card-detail-empty");
const cardDetailContent = document.querySelector("#card-detail-content");
const cardDetailTemplate = document.querySelector("#card-detail-template");
const cardDetailTitle = document.querySelector("#card-detail-title");
const mostExpensiveEmpty = document.querySelector("#most-expensive-empty");
const mostExpensiveCard = document.querySelector("#most-expensive-card");
const mostExpensiveImage = document.querySelector("#most-expensive-image");
const mostExpensiveImageState = document.querySelector("#most-expensive-image-state");
const mostExpensivePrice = document.querySelector("#most-expensive-price");
const mostExpensiveContext = document.querySelector("#most-expensive-context");
const mostExpensiveDetail = document.querySelector("#most-expensive-detail");
const overviewFilterSummary = document.querySelector("#overview-filter-summary");
const resetOverviewChartFilters = document.querySelector(
  "#reset-overview-chart-filters",
);
const cardPreview = document.querySelector("#card-preview");
const cardPreviewImage = document.querySelector("#card-preview-image");
const cardPreviewImageState = document.querySelector("#card-preview-image-state");
const cardPreviewName = document.querySelector("#card-preview-name");
const cardPreviewMeta = document.querySelector("#card-preview-meta");
const typeSelect = document.querySelector("#type-filter");
const typeAnalysisError = document.querySelector("#type-analysis-error");
const typeAnalysisStatus = document.querySelector("#type-analysis-status");
const typeRows = document.querySelector("#type-analysis-rows");
const typeResultSummary = document.querySelector("#type-result-summary");
const resetTypeChartFilters = document.querySelector(
  "#reset-type-chart-filters",
);
const deckNumberInputs = new Map(
  [...document.querySelectorAll("[data-deck-number]")].map((input) => [
    input.dataset.deckNumber,
    input,
  ]),
);
const deckRangeInputs = new Map(
  [...document.querySelectorAll("[data-deck-range]")].map((input) => [
    input.dataset.deckRange,
    input,
  ]),
);
const deckLandStack = document.querySelector("#deck-land-stack");
const deckLandLegend = document.querySelector("#deck-land-legend");
const deckLandMessage = document.querySelector("#deck-land-message");
const distributionLists = {
  colors: document.querySelectorAll('[data-distribution="colors"]'),
  types: document.querySelectorAll('[data-distribution="types"]'),
  keywords: document.querySelectorAll('[data-distribution="keywords"]'),
  sets: document.querySelectorAll('[data-distribution="sets"]'),
  rarities: document.querySelectorAll('[data-distribution="rarities"]'),
  manaValues: document.querySelectorAll('[data-distribution="manaValues"]'),
};
const chartTargets = {
  colors: document.querySelectorAll('[data-chart="colors"]'),
  types: document.querySelectorAll('[data-chart="types"]'),
  keywords: document.querySelectorAll('[data-chart="keywords"]'),
  sets: document.querySelectorAll('[data-chart="sets"]'),
  rarities: document.querySelectorAll('[data-chart="rarities"]'),
  manaValues: document.querySelectorAll('[data-chart="manaValues"]'),
};
const facetKinds = ["keywords", "sets", "rarities"];
const facetAnalyses = Object.fromEntries(
  facetKinds.map((kind) => [
    kind,
    {
      target: chartTargets[kind][0],
      manaTarget: document.querySelector(`[data-facet-mana-chart="${kind}"]`),
      metrics: {
        quantity: document.querySelector(`#${kind}-metric-quantity`),
        distinctNames: document.querySelector(`#${kind}-metric-distinct-names`),
        value: document.querySelector(`#${kind}-metric-value`),
      },
      rows: document.querySelector(`#${kind}-analysis-rows`),
      summary: document.querySelector(`#${kind}-result-summary`),
      reset: document.querySelector(`#reset-${kind}-chart-filters`),
      entries: null,
      baseItems: undefined,
      manaEntries: [],
      filters: { facet: [], manaValues: [] },
    },
  ]),
);
const typeChartTargets = {
  colors: document.querySelector('[data-type-chart="colors"]'),
  manaValues: document.querySelector('[data-type-chart="manaValues"]'),
};
const chartNames = {
  colors: "Couleurs",
  types: "Types",
  keywords: "Mots-clés",
  sets: "Extensions",
  rarities: "Raretés",
  manaValues: "Valeurs de mana",
};
const deckColorNames = {
  W: "Blanc",
  U: "Bleu",
  B: "Noir",
  R: "Rouge",
  G: "Vert",
};
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const cardImageRequestIds = new WeakMap();
const cardImageObjectUrls = new WeakMap();
const pendingCardImages = new Map();
const relatedTokenImages = new WeakMap();
const relatedTokenObserver = new IntersectionObserver((entries, observer) => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    observer.unobserve(target);
    const preview = relatedTokenImages.get(target);
    relatedTokenImages.delete(target);
    if (preview && target.isConnected) {
      void showCardImage(preview.token, preview.image, preview.imageState, "small");
    }
  }
}, { rootMargin: "100px" });
const PREVIEW_HOVER_DELAY_MS = 350;
const PREVIEW_FOCUS_DELAY_MS = 150;
let cardPreviewTimer;
let cardPreviewTarget;
let cardDetailRequestId = 0;
let catalogSearchTimer;
let catalogSearch;
let catalogSearchSubmission = 0;
let openedCardDetail;
let cardDetailLanguageDirty = false;
const alternatePrintedTextRequests = new Map();
const englishRelatedTokenRequests = new Map();
let refreshCardDetailEdhrecStats;
let searchableCards = [];
let collectionSnapshotCurrent = false;
let dashboardRequest = 0;
let overviewDashboard;
let dashboardDiagnostics;
let localizationRevision = 0;
const overviewChartFilters = { colors: [], types: [], manaValues: [] };
let typeAnalysis;
let typeAnalysisPending = false;
let typeAnalysisRequest = 0;
const analysisLabelsDirty = new Set();
const typeChartFilters = { colors: [], manaValues: [] };
const tableSortStates = new WeakMap();
const analysisContexts = new WeakMap();
let collectionItems = [];
let appliedCardFilters;
let cardFilterOptionsDirty = true;
let setReleaseDates = {};
let collectionRowsDirty = false;
let collectionFrame;
const virtualTables = new WeakMap();
const tableExportButtons = new WeakMap();
let managedCollections = [];
let collectionUpdateTarget;
let importInProgress = false;
let selectedImportFile;
const pageElements = new Map(
  PAGE_IDS.map((page) => [page, document.querySelector(`[data-page="${page}"]`)]),
);
const navigationLinks = document.querySelectorAll("[data-nav-page]");

const tauriCore = window.__TAURI__?.core;
const invoke = tauriCore?.invoke;
const cardLanguageSelect = document.querySelector("#card-language");
const cardLanguageStatus = document.querySelector("#card-language-status");
setCardLanguage(localStorage.getItem("dicomtg-card-language"));
const deckWorkspace = createDeckWorkspace(invoke, {
  createColorSymbols, formatCount, showCardDetail, showCardImage, clearCardImage, prefillLandBuilder,
});

function showPage(page) {
  hideCardPreview();
  for (const [pageId, element] of pageElements) {
    element.hidden = pageId !== page;
  }
  for (const link of navigationLinks) {
    if (link.dataset.navPage === page) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  document.title = `${pageElements.get(page).dataset.pageTitle} · DicoMTG`;
}

function routeFromLocation() {
  const page = pageFromHash(window.location.hash);
  if (window.location.hash !== `#${page}`) {
    window.history.replaceState(null, "", `#${page}`);
  }
  showPage(page);
  renderActiveCollectionPage(page);
  if (page === "data") loadImageCacheStats();
  if (page === "deck") deckWorkspace.open();
  else deckWorkspace.close();
}

function renderActiveCollectionPage(page) {
  const labelsChanged = analysisLabelsDirty.delete(page);
  if (page === "card" && openedCardDetail && cardDetailLanguageDirty) {
    showCardDetail(openedCardDetail, false);
  }
  if (page === "overview" && overviewDashboard?.dirty) renderOverviewAnalysis();
  const facetAnalysis = facetAnalyses[page];
  if (facetAnalysis?.entries) {
    if (!facetAnalysis.baseItems || labelsChanged) renderFacetAnalysis(page, facetAnalysis.entries);
    else renderVirtualWindow(facetAnalysis.rows);
  }
  if (page === "types") {
    if (typeAnalysisPending) void loadTypeAnalysis();
    else if (labelsChanged && typeAnalysis) renderTypeAnalysisResults();
    else renderVirtualWindow(typeRows);
  }
  if (page === "collection") {
    refreshCardFilterOptions();
    if (collectionRowsDirty) renderItems(collectionItems);
    else renderVirtualWindow(rows);
  }
}

function navigateToPage(page) {
  if (window.location.hash === `#${page}`) showPage(page);
  else window.location.hash = page;
}

function currentQuery() {
  const data = new FormData(form);
  return {
    ...Object.fromEntries(data),
    name: collectionSearch.value,
    colors: data.getAll("color").map(String),
  };
}

function renderCollectionFilterResults() {
  collectionItems = filterCollectionCards(searchableCards, appliedCardFilters);
  collectionRowsDirty = true;
  const count = collectionItems.length;
  setUiText(document.querySelector("#result-summary"), () =>
    countText(count, "{count} résultat", "{count} résultats", formatCount(count)));
  const waitingForCatalog = Boolean((appliedCardFilters?.format || appliedCardFilters?.loyalty)
    && searchableCards.some((card) => card.uuid && card.rarity !== "token")
    && !searchableCards.some((card) => card.legalFormats != null));
  cardFiltersCatalogStatus.hidden = !waitingForCatalog;
  setUiText(cardFiltersCatalogStatus, waitingForCatalog
    ? "La loyauté et la légalité par format sont disponibles après l’actualisation du catalogue dans Données."
    : "");
}

function replaceSuggestions(list, values) {
  list.replaceChildren(
    ...values.map((value) => {
      const option = document.createElement("option");
      option.value = value;
      return option;
    }),
  );
}

function refreshNameSuggestions() {
  replaceSuggestions(
    cardNameSuggestionsList,
    cardNameSuggestions(searchableCards.filter((card) => card.uuid), collectionSearch.value),
  );
}

function searchCardCatalog(search) {
  if (catalogSearch?.search !== search) {
    const request = { search, results: invoke("search_card_catalog", { search }) };
    catalogSearch = request;
    request.results.catch(() => {
      if (catalogSearch === request) catalogSearch = undefined;
    });
  }
  return catalogSearch;
}

function refreshDetailSuggestions() {
  window.clearTimeout(catalogSearchTimer);
  const search = cardDetailSearch.value.trim();
  if (catalogSearch?.search !== search) replaceSuggestions(cardDetailSuggestionsList, []);
  if (!invoke || [...search].length < 2) return;

  catalogSearchTimer = window.setTimeout(async () => {
    const request = searchCardCatalog(search);
    try {
      const cards = await request.results;
      if (catalogSearch === request && cardDetailSearch.value.trim() === search
        && pageFromHash(window.location.hash) === "card") {
        replaceSuggestions(cardDetailSuggestionsList, cardNameSuggestions(cards, search));
      }
    } catch {
      // The form reports search errors when submitted.
    }
  }, 150);
}

async function submitCardDetailSearch(event) {
  event.preventDefault();
  window.clearTimeout(catalogSearchTimer);
  const search = cardDetailSearch.value.trim();
  if (!invoke || !search) return;
  const submission = ++catalogSearchSubmission;
  const detailId = cardDetailRequestId;
  const isCurrent = () => submission === catalogSearchSubmission && detailId === cardDetailRequestId
    && search === cardDetailSearch.value.trim() && pageFromHash(window.location.hash) === "card";
  cardDetailSearchError.hidden = true;

  let message = "Aucune carte trouvée.";
  try {
    const cards = await searchCardCatalog(search).results;
    if (!isCurrent()) return;
    const card = findCardsByName(cards, search)[0] ?? cards[0];
    if (card) {
      showCardDetail({ ...card, catalogOnly: true, quantity: 0 });
      return;
    }
  } catch {
    message = "Impossible de rechercher dans le catalogue Magic.";
  }
  if (isCurrent()) {
    setUiText(cardDetailSearchError, message);
    cardDetailSearchError.hidden = false;
  }
}

function refreshCardFilterOptions() {
  if (!cardFiltersAdvanced.open || !cardFilterOptionsDirty) return;
  const selectedType = cardTypeFilter.value;
  const types = new Set();
  const subtypes = new Set();
  for (const card of searchableCards) {
    for (const type of card.types ?? []) types.add(type);
    for (const subtype of cardSubtypes(card)) subtypes.add(subtype);
  }
  if (selectedType) types.add(selectedType);
  cardTypeFilter.replaceChildren(new Option(t("Tous les types"), ""), ...[...types]
    .sort((a, b) => compareLocalized(distributionLabel("types", a), distributionLabel("types", b)))
    .map((type) => new Option(distributionLabel("types", type), type)));
  cardTypeFilter.value = selectedType;
  replaceSuggestions(cardSubtypeSuggestions, [...subtypes].sort((a, b) => a.localeCompare(b, "fr")));
  cardFilterOptionsDirty = false;
}

function invalidateCardSearchControls() {
  catalogSearch = undefined;
  if (document.activeElement === collectionSearch) refreshNameSuggestions();
  if (document.activeElement === cardDetailSearch) refreshDetailSuggestions();
  cardFilterOptionsDirty = true;
}

function updateSearchableCards(cards) {
  searchableCards = cards;
  collectionSnapshotCurrent = true;
  for (const analysis of Object.values(facetAnalyses)) {
    analysis.baseItems = undefined;
    analysisContexts.delete(analysis.rows);
    virtualTables.delete(analysis.rows);
    analysis.rows.replaceChildren();
  }
  invalidateCardSearchControls();
}

function setLoading(loading) {
  submitButton.disabled = loading;
  setUiText(submitButton, loading ? "Chargement…" : "Appliquer");
  setTableExportAvailable(rows, !loading && virtualTables.has(rows));
}

function setImportLoading(loading, reimport = false) {
  importButton.disabled = loading;
  fileInput.disabled = loading;
  collectionUrlInput.disabled = loading;
  collectionNameInput.disabled = loading;
  cancelCollectionUpdateButton.disabled = loading;
  setUiText(importButton, loading
    ? (reimport ? "Import en cours…" : "Enregistrement…")
    : collectionUpdateTarget
      ? "Mettre à jour"
      : "Ajouter");
}

function showError(message) {
  setUiText(errorRegion, message);
  errorRegion.hidden = false;
  setUiText(statusRegion, "Échec du chargement");
}

function clearError() {
  errorRegion.textContent = "";
  errorRegion.hidden = true;
}

function showImportError(message) {
  setUiText(importError, message);
  importError.hidden = false;
  fileInput.setAttribute("aria-invalid", "true");
  collectionUrlInput.setAttribute("aria-invalid", "true");
  collectionNameInput.setAttribute("aria-invalid", "true");
  setUiText(statusRegion, "Échec de l’import");
}

function clearImportError() {
  importError.textContent = "";
  importError.hidden = true;
  fileInput.removeAttribute("aria-invalid");
  collectionUrlInput.removeAttribute("aria-invalid");
  collectionNameInput.removeAttribute("aria-invalid");
}

function setReferenceLoading(loading) {
  referenceButton.disabled = loading;
  setUiText(referenceButton, loading ? "Actualisation en cours…" : "Actualiser");
}

function showReferenceError(message) {
  setUiText(referenceError, message);
  referenceError.hidden = false;
  setUiText(statusRegion, "Échec de l’actualisation");
}

function clearReferenceError() {
  referenceError.textContent = "";
  referenceError.hidden = true;
}

function renderImageCacheStats(stats) {
  setUiText(imageCacheUsage, "{used} sur {capacity} · {count} images", {
    used: () => formatBytes(stats.totalBytes), capacity: () => formatBytes(stats.capacityBytes),
    count: () => formatCount(stats.imageCount),
  });
  imageCacheProgress.max = stats.capacityBytes || 1;
  imageCacheProgress.value = Math.min(stats.totalBytes, stats.capacityBytes);
  clearImageCacheButton.disabled = stats.imageCount === 0;
}

async function loadImageCacheStats() {
  imageCacheError.hidden = true;
  setUiText(imageCacheUsage, "Calcul de l’occupation…");
  clearImageCacheButton.disabled = true;
  try {
    if (!invoke) throw new Error("L’interface doit être ouverte depuis l’application DicoMTG.");
    renderImageCacheStats(await invoke("load_image_cache_stats"));
  } catch (error) {
    imageCacheError.textContent = String(error);
    imageCacheError.hidden = false;
    setUiText(imageCacheUsage, "Occupation indisponible");
  }
}

function renderOverviewMetrics(metrics) {
  document.querySelector("#metric-quantity").textContent = formatCount(
    metrics.totalQuantity,
  );
  document.querySelector("#metric-distinct-names").textContent = formatCount(
    metrics.distinctNames,
  );
  document.querySelector("#metric-distinct-printings").textContent = formatCount(
    metrics.matchedPrintings,
  );
  document.querySelector("#metric-value").textContent = formatCurrency(
    metrics.totalValueCents,
  );
}

function renderMetrics(metrics) {
  renderOverviewMetrics(metrics);
  document.querySelector("#metric-coverage").textContent = formatPercent(
    metrics.priceCoverageBasisPoints,
  );
  document.querySelector("#metric-unpriced").textContent = formatCount(
    metrics.unpricedPrintings,
  );
  setUiText(catalogStatus, metrics.catalogCards
    ? () => countText(metrics.catalogCards, "{count} carte", "{count} cartes", formatCount(metrics.catalogCards))
    : "Non installé");
  setUiText(priceStatus, metrics.referencePrices ? "{count} prix" : "Non installé", {
    count: () => formatCount(metrics.referencePrices),
  });
}

function appendCell(row, value, className) {
  const cell = document.createElement("td");
  if (value instanceof Node) cell.append(value);
  else cell.textContent = value;
  if (className) cell.className = className;
  row.append(cell);
}

function appendDetailFact(facts, label, value, className) {
  const fact = document.createElement("div");
  if (className) fact.className = className;
  const term = document.createElement("dt");
  const description = document.createElement("dd");
  setUiText(term, label);
  if (value instanceof Node) description.append(value);
  else description.textContent = value;
  fact.append(term, description);
  facts.append(fact);
  return fact;
}

function createManaSymbolText(value, fallback = t("Indisponible")) {
  const content = String(value ?? "").trim() || fallback;
  const container = document.createElement("span");
  container.className = "mana-symbol-text";
  for (const part of manaSymbolParts(content)) {
    if (typeof part === "string") {
      container.append(document.createTextNode(part));
      continue;
    }
    const image = document.createElement("img");
    image.className = "mana-symbol";
    image.src = part.url;
    image.alt = part.label;
    image.title = part.label;
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    image.addEventListener(
      "error",
      () => image.replaceWith(document.createTextNode(part.symbol)),
      { once: true },
    );
    container.append(image);
  }
  return container;
}

function createColorSymbols(colors, fallback = "—") {
  return createManaSymbolText(
    colors.map((color) => `{${color}}`).join(""),
    fallback,
  );
}

function setManaSymbolText(target, value, fallback) {
  target.replaceChildren(createManaSymbolText(value, fallback));
}

function clearCardImage(image, state) {
  cardImageRequestIds.set(image, (cardImageRequestIds.get(image) ?? 0) + 1);
  const objectUrl = cardImageObjectUrls.get(image);
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  cardImageObjectUrls.delete(image);
  image.hidden = true;
  image.removeAttribute("src");
  image.alt = "";
  state.hidden = false;
}

function loadCardImageBlob(item, size, face) {
  const scryfallId = item.scryfallId ?? null;
  const setCode = item.setCode ?? "";
  const collectorNumber = item.collectorNumber ?? "";
  const key = JSON.stringify([scryfallId, setCode, collectorNumber, size, face]);
  let pending = pendingCardImages.get(key);
  if (!pending) {
    pending = invoke("load_card_image_bytes", { scryfallId, setCode, collectorNumber, size, face })
      .then((bytes) => new Blob([bytes], { type: "image/jpeg" }))
      .finally(() => pendingCardImages.delete(key));
    pendingCardImages.set(key, pending);
  }
  return pending;
}

async function showCardImage(item, image, state, size = "normal", face = "front") {
  clearCardImage(image, state);
  const requestId = cardImageRequestIds.get(image);
  const isCurrent = () => cardImageRequestIds.get(image) === requestId;
  let imageUrl = cardImageUrl(item, size, face);

  if (!imageUrl) {
    setUiText(state, "Illustration indisponible pour cette carte non appariée.");
    return;
  }

  setUiText(state, "Chargement de l’illustration…");
  setUiAttribute(image, "alt", "{face} de la carte Magic : {name}", {
    face: () => t(face === "back" ? "Verso" : "Recto"), name: () => displayedCardName(item),
  });
  if (invoke) {
    try {
      const blob = await loadCardImageBlob(item, size, face);
      if (!isCurrent()) return;
      imageUrl = URL.createObjectURL(blob);
      cardImageObjectUrls.set(image, imageUrl);
    } catch {
      if (!isCurrent()) return;
      imageUrl = cardImageUrl(item, size, face);
    }
  }

  image.onload = () => {
    if (!isCurrent()) return;
    image.hidden = false;
    state.hidden = true;
  };
  image.onerror = () => {
    if (!isCurrent()) return;
    image.hidden = true;
    setUiText(state, "Illustration indisponible hors ligne ou pour cette impression.");
    state.hidden = false;
  };
  image.src = imageUrl;
}

function positionCardPreview(target) {
  const gap = 12;
  const edge = 12;
  const targetBox = target.getBoundingClientRect();
  const previewBox = cardPreview.getBoundingClientRect();
  let left = targetBox.right + gap;
  if (left + previewBox.width > window.innerWidth - edge) {
    left = targetBox.left - previewBox.width - gap;
  }
  const top = Math.min(
    Math.max(targetBox.top - gap, edge),
    window.innerHeight - previewBox.height - edge,
  );
  cardPreview.style.left = `${Math.max(left, edge)}px`;
  cardPreview.style.top = `${Math.max(top, edge)}px`;
}

function openCardPreview(item, target) {
  cardPreviewTarget = target;
  cardPreviewName.textContent = displayedCardName(item);
  cardPreviewMeta.textContent = `${item.setCode} · ${t("n° {number}", { number: item.collectorNumber })}`;
  cardPreview.hidden = false;
  target.setAttribute("aria-describedby", "card-preview");
  positionCardPreview(target);
  showCardImage(item, cardPreviewImage, cardPreviewImageState, "small");
}

function scheduleCardPreview(item, target, delay) {
  window.clearTimeout(cardPreviewTimer);
  cardPreviewTimer = window.setTimeout(() => {
    cardPreviewTimer = undefined;
    openCardPreview(item, target);
  }, delay);
}

function hideCardPreview() {
  window.clearTimeout(cardPreviewTimer);
  cardPreviewTimer = undefined;
  if (cardPreviewTarget) cardPreviewTarget.removeAttribute("aria-describedby");
  cardPreviewTarget = undefined;
  if (!cardPreview.hidden) {
    clearCardImage(cardPreviewImage, cardPreviewImageState);
  }
  cardPreview.hidden = true;
}

function attachCardPreview(target, item) {
  target.addEventListener("mouseenter", () => {
    scheduleCardPreview(item, target, PREVIEW_HOVER_DELAY_MS);
  });
  target.addEventListener("mouseleave", () => {
    if (document.activeElement !== target) hideCardPreview();
  });
  target.addEventListener("focus", () => {
    scheduleCardPreview(item, target, PREVIEW_FOCUS_DELAY_MS);
  });
  target.addEventListener("blur", hideCardPreview);
}

function clearCardDetail() {
  relatedTokenObserver.disconnect();
  for (const image of cardDetailContent.querySelectorAll(".card-image-frame > img")) {
    clearCardImage(image, image.parentElement.querySelector("p"));
  }
  cardDetailContent.replaceChildren();
}

function createCardImageFrame() {
  const frame = document.createElement("div");
  frame.className = "card-image-frame";
  const image = document.createElement("img");
  image.className = "card-detail-image";
  image.decoding = "async";
  image.referrerPolicy = "no-referrer";
  image.hidden = true;
  const imageState = document.createElement("p");
  imageState.setAttribute("aria-live", "polite");
  setUiText(imageState, "Illustration en attente.");
  frame.append(image, imageState);
  return { frame, image, imageState };
}

function renderCardPrinting(item, gallery) {
  const printing = document.createElement("article");
  printing.className = "card-printing";
  const visual = document.createElement("figure");
  visual.className = "card-printing-visual";
  const { frame, image, imageState } = createCardImageFrame();

  if (item.hasBackFace) {
    let face = "front";
    const flip = document.createElement("button");
    flip.className = "card-detail-flip";
    flip.type = "button";
    flip.innerHTML = '<span aria-hidden="true">↻</span>';
    const updateFlip = () => {
      const label = face === "front" ? "Afficher le verso" : "Afficher le recto";
      setUiAttribute(flip, "aria-label", label);
      setUiAttribute(flip, "title", label);
    };
    updateFlip();
    flip.addEventListener("click", () => {
      face = face === "front" ? "back" : "front";
      updateFlip();
      showCardImage(item, image, imageState, "normal", face);
    });
    frame.append(flip);
  }

  const caption = document.createElement("figcaption");
  const setName = document.createElement("strong");
  setName.className = "card-printing-set";
  setName.textContent = displayedSetName(item.setCode);
  const number = document.createElement("span");
  number.className = "card-printing-number";
  setUiText(number, "n° {number}", { number: item.collectorNumber });
  caption.append(setName, number);
  visual.append(frame, caption);

  const prices = document.createElement("dl");
  prices.className = "card-printing-prices";
  for (const [label, value] of [
    ["Non-foil", item.normalPriceCents],
    ["Foil", item.foilPriceCents],
  ]) {
    const price = document.createElement("div");
    const term = document.createElement("dt");
    const amount = document.createElement("dd");
    setUiText(term, label);
    amount.textContent = formatCurrency(value);
    price.append(term, amount);
    prices.append(price);
  }

  printing.append(visual);
  if (!item.catalogOnly) printing.append(prices);
  gallery.append(printing);
  showCardImage(item, image, imageState);
  return { item, setName };
}

function appendRelatedTokens(section, tokens, seenIds) {
  const gallery = section.querySelector(".related-token-gallery");
  for (const token of tokens) {
    if (seenIds.has(token.scryfallId)) continue;
    seenIds.add(token.scryfallId);

    const visual = document.createElement("figure");
    visual.className = "card-printing-visual";
    const { frame, image, imageState } = createCardImageFrame();
    const caption = document.createElement("figcaption");
    const name = document.createElement("strong");
    name.className = "card-printing-set";
    name.textContent = displayedCardName(token);
    const type = document.createElement("span");
    type.className = "card-printing-number";
    type.textContent = token.typeLine;
    caption.append(name, type);
    visual.append(frame, caption);
    gallery.append(visual);
    relatedTokenImages.set(frame, { token, image, imageState });
    relatedTokenObserver.observe(frame);
  }
  section.hidden = false;
}

function renderCardLegalities(target, legalities) {
  const labels = {
    legal: "Légale",
    not_legal: "Non légale",
    banned: "Bannie",
    restricted: "Restreinte",
    suspended: "Suspendue",
  };
  for (const element of target.querySelectorAll("[data-format]")) {
    const status = legalities?.[element.dataset.format];
    setUiText(element, labels[status] ?? "Indisponible");
    element.dataset.status = status ?? "";
  }
}

function loadAlternatePrintedText(oracleId, language) {
  const key = `${oracleId}:${language}`;
  const cached = alternatePrintedTextRequests.get(key);
  if (cached) return cached;

  if (alternatePrintedTextRequests.size >= 128) {
    alternatePrintedTextRequests.delete(alternatePrintedTextRequests.keys().next().value);
  }
  const request = invoke("load_card_printed_text", { oracleId, language }).catch(() => {
    if (alternatePrintedTextRequests.get(key) === request) {
      alternatePrintedTextRequests.delete(key);
    }
    return null;
  });
  alternatePrintedTextRequests.set(key, request);
  return request;
}

function loadEnglishRelatedTokens({ setCode, collectorNumber, oracleId }) {
  const key = `${setCode}\0${collectorNumber}\0${oracleId}`;
  const cached = englishRelatedTokenRequests.get(key);
  if (cached) return cached;

  if (englishRelatedTokenRequests.size >= 128) {
    englishRelatedTokenRequests.delete(englishRelatedTokenRequests.keys().next().value);
  }
  const request = invoke("load_card_related_tokens", { setCode, collectorNumber, oracleId })
    .catch(() => {
      if (englishRelatedTokenRequests.get(key) === request) {
        englishRelatedTokenRequests.delete(key);
      }
      return [];
    });
  englishRelatedTokenRequests.set(key, request);
  return request;
}

async function localizeCardDetail({ printings, rules, legalities, relatedTokens }, requestId) {
  if (!invoke) return;
  const language = cardLanguage();
  let alternateLookup;
  let hasLocalizedText = false;
  let hasDisplayedRules = false;
  let hasLegalities = false;
  let englishTokenCandidate;
  const seenTokenIds = new Set();
  const loadPrinting = ({ item }) => invoke("load_card_localization", {
    setCode: item.setCode,
    collectorNumber: item.collectorNumber,
    language,
  }).catch(() => null);
  const concurrency = 3;
  if (requestId !== cardDetailRequestId) return;
  const pending = printings.slice(0, concurrency).map(loadPrinting);
  for (const [index, { item, setName }] of printings.entries()) {
    if (requestId !== cardDetailRequestId) return;
    try {
      const slot = index % concurrency;
      const localization = await pending[slot];
      if (requestId !== cardDetailRequestId) return;
      const next = printings[index + concurrency];
      if (next) pending[slot] = loadPrinting(next);
      if (!localization) continue;
      setName.textContent = displayedSetName(item.setCode, localization.setName);
      if (localization.relatedTokens?.length) {
        appendRelatedTokens(relatedTokens, localization.relatedTokens, seenTokenIds);
      } else if (!englishTokenCandidate && localization.needsEnglishTokenLookup) {
        englishTokenCandidate = {
          setCode: item.setCode,
          collectorNumber: item.collectorNumber,
          oracleId: localization.oracleId,
        };
      }
      if (!hasLegalities && localization.legalities) {
        renderCardLegalities(legalities, localization.legalities);
        hasLegalities = true;
      }
      if (!hasLocalizedText && localization.localizedText) {
        setManaSymbolText(rules, localization.localizedText);
        hasLocalizedText = true;
        hasDisplayedRules = true;
      } else if (!hasDisplayedRules && localization.fallbackText) {
        setManaSymbolText(rules, localization.fallbackText);
        hasDisplayedRules = true;
      }
      if (language !== "en" && !hasLocalizedText && !alternateLookup && localization.oracleId) {
        alternateLookup = loadAlternatePrintedText(localization.oracleId, language).then((text) => {
          if (text && !hasLocalizedText && requestId === cardDetailRequestId) {
            setManaSymbolText(rules, text);
            hasDisplayedRules = true;
          }
        });
      }
    } catch {
      // The local catalog remains a complete offline fallback.
    }
  }
  let tokenLookup;
  if (englishTokenCandidate && seenTokenIds.size === 0 && requestId === cardDetailRequestId) {
    tokenLookup = loadEnglishRelatedTokens(englishTokenCandidate).then((tokens) => {
      if (requestId === cardDetailRequestId && tokens.length) {
        appendRelatedTokens(relatedTokens, tokens, seenTokenIds);
      }
    });
  }
  await Promise.all([alternateLookup, tokenLookup]);
}

async function localizeCardVariants(details, requestId) {
  for (const detail of details) {
    if (requestId !== cardDetailRequestId) return;
    await localizeCardDetail(detail, requestId);
  }
}

function renderEdhrecGauge(gauge, fraction, text, invertColor = false) {
  const progress = fraction ?? 0;
  const hue = (invertColor ? 1 - progress : progress) * 120;
  const fill = gauge.querySelector("[data-gauge-fill]");
  fill.setAttribute("stroke", `hsl(${hue}, 76%, 54%)`);
  fill.setAttribute("stroke-dasharray", `${progress} 1`);
  gauge.toggleAttribute("data-empty", fraction == null);
  gauge.querySelector("[data-gauge-value]").textContent = text;
}

function renderCardEdhrecStats(stats, block) {
  const salt = stats?.saltScore;
  const ratio = stats?.rankRatio;
  renderEdhrecGauge(
    block.querySelector("[data-salt-gauge]"),
    salt == null ? null : salt / 4,
    salt?.toLocaleString(cardLanguage(), { maximumFractionDigits: 2 }) ?? t("Indisponible"),
    true,
  );
  renderEdhrecGauge(
    block.querySelector("[data-rank-gauge]"),
    ratio,
    ratio?.toLocaleString(cardLanguage(), { minimumFractionDigits: 3, maximumFractionDigits: 3 })
      ?? t("Indisponible"),
  );
  block.querySelector("[data-rank-position]").textContent =
    stats?.rank == null ? "" : t("n° {number}", { number: formatCount(stats.rank) });
}

async function loadCardEdhrecStats(detail, requestId) {
  const { uuid, block } = detail;
  if (!invoke || !uuid) return;
  const lookupId = ++detail.edhrecLookupId;
  try {
    const stats = await invoke("load_card_edhrec_stats", { uuid });
    if (requestId === cardDetailRequestId && lookupId === detail.edhrecLookupId) {
      renderCardEdhrecStats(stats, block);
    }
  } catch {
    // The card detail remains available if the local score lookup fails.
  }
}

function renderCardDetailVariant({ kind, cards }, showHeading) {
  const block = document.importNode(cardDetailTemplate.content.firstElementChild, true);
  const representative = cards.find((card) => card.uuid) ?? cards[0];
  if (showHeading) {
    let title = t(kind === "unresolved" ? "Impressions à identifier" : "Carte");
    if (kind === "token") {
      const stats = representative.power != null && representative.toughness != null
        ? ` ${representative.power}/${representative.toughness}`
        : "";
      title = [t("Jeton") + stats, ...(representative.keywords ?? []).map((keyword) => distributionLabel("keywords", keyword))].join(" · ");
    }
    const heading = block.querySelector(".card-variant-title");
    heading.textContent = title;
    heading.hidden = false;
    block.setAttribute("aria-label", title);
  }
  if (kind !== "card") block.querySelector(".card-edhrec-gauges").remove();

  const mergedValues = (key) => [
    ...new Set(cards.flatMap((card) => card[key] ?? []).filter(Boolean)),
  ];
  const rarities = [
    ...new Set(cards.map((card) => card.rarity).filter(Boolean)),
  ].map((rarity) => distributionLabel("rarities", rarity));
  const quantity = cards.reduce((total, card) => total + card.quantity, 0);
  const facts = [
    ["Rareté", formatList(rarities)],
    ["Valeur de mana", formatOptionalText(representative.manaValue)],
    ["Coût de mana", createManaSymbolText(representative.manaCost)],
    ["Couleurs", createColorSymbols(mergedValues("colors"), t("Indisponible"))],
    [
      "Identité couleur",
      createColorSymbols(mergedValues("colorIdentity"), t("Indisponible")),
    ],
    ["Types", formatList(mergedValues("types").map((type) => distributionLabel("types", type)))],
    ["Mots-clés", formatList(mergedValues("keywords").map((keyword) => distributionLabel("keywords", keyword)))],
    ["Force", formatOptionalText(representative.power)],
    ["Endurance", formatOptionalText(representative.toughness)],
  ];
  const factsList = block.querySelector(".card-detail-grid");
  const quantityBlock = appendDetailFact(factsList, "Quantité possédée", formatCount(quantity), "card-detail-quantity");
  for (const [label, value] of facts) appendDetailFact(factsList, label, value);
  const rules = block.querySelector(".card-detail-rules p");
  setManaSymbolText(rules, formatOptionalText(representative.rulesText));
  const gallery = block.querySelector(".card-detail-printings");
  if (representative.catalogOnly) {
    const section = gallery.closest(".card-detail-printings-section");
    setUiText(section.querySelector("h3"), "Impression du catalogue");
    setUiAttribute(section, "aria-label", "Impression du catalogue");
  }
  return {
    block,
    quantity,
    quantityBlock,
    rules,
    legalities: block.querySelector(".card-legality-list"),
    relatedTokens: block.querySelector("[data-related-tokens]"),
    printings: groupCardPrintings(cards).map((printing) => renderCardPrinting(printing, gallery)),
    uuid: kind === "card" ? representative.uuid : null,
    edhrecLookupId: 0,
  };
}

async function loadCardCollectionQuantities(variants, details, requestId) {
  if (!invoke || !details.some(({ quantity }) => quantity > 0)) return;
  try {
    const counts = await invoke("load_card_collection_quantities", {
      variants: variants.map(({ cards }) => ({
        uuids: [...new Set(cards.flatMap(({ uuid }) => uuid ? [uuid] : []))],
        unresolvedNames: [...new Set(cards.flatMap(({ uuid, name }) => uuid ? [] : [name]))],
      })),
    });
    if (requestId !== cardDetailRequestId) return;

    for (const [index, { quantity, quantityBlock }] of details.entries()) {
      const collections = counts[index];
      if (quantity === 0 || collections.reduce((total, entry) => total + entry.quantity, 0) !== quantity) continue;
      const list = document.createElement("ul");
      list.className = "card-detail-collection-quantities";
      for (const { name, quantity } of collections) {
        const row = document.createElement("li");
        const label = document.createElement("span");
        label.textContent = name;
        label.title = name;
        const amount = document.createElement("span");
        amount.textContent = formatCount(quantity);
        row.append(label, amount);
        list.append(row);
      }
      const breakdown = document.createElement("dd");
      breakdown.className = "card-detail-collection-breakdown";
      breakdown.append(list);
      quantityBlock.append(breakdown);
    }
  } catch {
    // Keep the total visible when the per-collection lookup is unavailable.
  }
}

function showCardDetail(item, navigate = true) {
  hideCardPreview();
  openedCardDetail = item;
  cardDetailLanguageDirty = false;
  const matchingCards = item.catalogOnly
    ? searchableCards.filter((card) => card.uuid && deckCardKey(card.name) === deckCardKey(item.name))
    : findCardsByName(searchableCards, item.name);
  const cards = matchingCards.length > 0
    ? matchingCards
    : [{ ...item, quantity: 0, catalogOnly: !!item.uuid }];
  const representative = cards.find((card) => card.uuid) ?? cards[0];
  const requestId = ++cardDetailRequestId;
  const visibleName = displayedCardName(representative);
  cardDetailSearch.value = visibleName;
  cardDetailSearchError.hidden = true;
  cardDetailTitle.textContent = visibleName;
  clearCardDetail();

  const variants = groupCardVariants(cards);
  const details = variants.map((variant) => renderCardDetailVariant(variant, variants.length > 1));
  cardDetailContent.append(...details.map(({ block }) => block));
  void loadCardCollectionQuantities(variants, details, requestId);
  refreshCardDetailEdhrecStats = () => {
    for (const detail of details) void loadCardEdhrecStats(detail, requestId);
  };
  refreshCardDetailEdhrecStats();
  void localizeCardVariants(details, requestId);
  cardDetailEmpty.hidden = true;
  cardDetailContent.hidden = false;
  if (navigate) {
    navigateToPage("card");
    window.requestAnimationFrame(() => cardDetailTitle.focus());
  }
}

function renderMostExpensiveCard(item) {
  if (!item) {
    clearCardImage(mostExpensiveImage, mostExpensiveImageState);
    mostExpensiveCard.hidden = true;
    mostExpensiveEmpty.hidden = false;
    return;
  }

  mostExpensivePrice.textContent = formatCurrency(item.priceCents);
  setUiText(mostExpensiveContext, item.quantity === 1
    ? "{count} exemplaire possédé · valeur totale {value}"
    : "{count} exemplaires possédés · valeur totale {value}", {
    count: () => formatCount(item.quantity), value: () => formatCurrency(item.priceCents * item.quantity),
  });
  mostExpensiveDetail.onclick = () => showCardDetail(item);
  mostExpensiveEmpty.hidden = true;
  mostExpensiveCard.hidden = false;
  showCardImage(item, mostExpensiveImage, mostExpensiveImageState);
}

function sortStateFor(rowsTarget) {
  return tableSortStates.get(rowsTarget) ?? DEFAULT_CARD_SORT;
}

function updateSortHeaders(table, state) {
  for (const header of table.tHead.rows[0].cells) {
    header.removeAttribute("aria-sort");
    if (header.dataset.sortKey === state.key) {
      header.setAttribute("aria-sort", state.direction);
    }
  }
}

function rerenderSortedTable(rowsTarget) {
  if (rowsTarget === rows) {
    renderItems(collectionItems);
    return;
  }
  const context = analysisContexts.get(rowsTarget);
  if (context) renderSortedAnalysisRows(rowsTarget, context);
}

function initializeSortableTables() {
  for (const table of document.querySelectorAll("table[data-sort-keys]")) {
    const keys = table.dataset.sortKeys.split(",");
    const headers = [...table.tHead.rows[0].cells];
    const rowsTarget = table.tBodies[0];
    if (!rowsTarget || keys.length !== headers.length) {
      throw new Error("Configuration de tri de tableau invalide.");
    }

    tableSortStates.set(rowsTarget, DEFAULT_CARD_SORT);
    headers.forEach((header, index) => {
      header.dataset.sortKey = keys[index];
      const label = header.textContent.trim();
      const button = document.createElement("button");
      button.type = "button";
      button.className = "sort-button";
      setUiText(button, label);
      setUiAttribute(button, "aria-label", "Trier par {label}", { label: () => t(label) });
      button.addEventListener("click", () => {
        const state = nextCardSort(sortStateFor(rowsTarget), keys[index]);
        tableSortStates.set(rowsTarget, state);
        updateSortHeaders(table, state);
        rerenderSortedTable(rowsTarget);
      });
      header.replaceChildren(button);
    });
    updateSortHeaders(table, DEFAULT_CARD_SORT);
  }
}

function setTableExportAvailable(target, available) {
  const button = tableExportButtons.get(target);
  if (button) button.disabled = !available;
}

function initializeTableExports() {
  for (const button of document.querySelectorAll("[data-export-table]")) {
    const target = document.getElementById(button.dataset.exportTable);
    tableExportButtons.set(target, button);
    button.addEventListener("click", () => exportTableCsv(target));
  }
}

function exportTableCsv(target) {
  const items = virtualTables.get(target)?.items;
  if (!items?.length) return;
  const columns = target.closest("table").dataset.sortKeys.split(",");
  const blob = new Blob([cardsTableCsv(items, columns)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `DicoMTG-${target.closest("[data-page]").dataset.pageTitle}.csv`;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderItems(items) {
  collectionRowsDirty = false;
  renderVirtualTable(
    rows,
    sortCards(items, sortStateFor(rows), setReleaseDates),
    createCollectionRow,
    "Aucune carte ne correspond aux filtres actuels.",
  );
}

function renderEmptyCardRows(target, columns, message) {
  setTableExportAvailable(target, false);
  const row = document.createElement("tr");
  const cell = row.insertCell();
  cell.colSpan = columns;
  cell.className = "empty-state";
  cell.textContent = t(message);
  target.replaceChildren(row);
}

function renderVirtualTable(target, items, createRow, emptyMessage) {
  hideCardPreview();
  const table = target.closest("table");
  const columns = table.tHead.rows[0].cells.length;
  table.setAttribute("aria-rowcount", Math.max(items.length, 1) + 1);
  if (items.length === 0) {
    virtualTables.delete(target);
    renderEmptyCardRows(target, columns, emptyMessage);
    return;
  }

  const spacers = [0, items.length].map((count) => {
    const spacer = document.createElement("tr");
    const cell = spacer.insertCell();
    spacer.className = "virtual-spacer";
    spacer.setAttribute("aria-hidden", "true");
    cell.colSpan = columns;
    cell.style.height = `${count * COLLECTION_ROW_HEIGHT}px`;
    return spacer;
  });
  virtualTables.set(target, { items, spacers, createRow, visible: new Map() });
  setTableExportAvailable(target, true);
  target.replaceChildren(...spacers);
  renderVirtualWindow(target);
}

function renderVirtualWindow(target) {
  const state = virtualTables.get(target);
  if (!state || target.closest("[data-page]").hidden) return;
  const { items, spacers, createRow, visible } = state;
  const count = items.length;
  const { start, end } = visibleCardRows(count, target.getBoundingClientRect().top, window.innerHeight);
  for (const [index, row] of visible) {
    if (index >= start && index < end) continue;
    if (row.contains(document.activeElement)) target.closest(".table-shell").focus({ preventScroll: true });
    row.remove();
    visible.delete(index);
  }

  const [topSpacer, bottomSpacer] = spacers;
  topSpacer.cells[0].style.height = `${start * COLLECTION_ROW_HEIGHT}px`;
  bottomSpacer.cells[0].style.height = `${(count - end) * COLLECTION_ROW_HEIGHT}px`;
  let next = bottomSpacer;
  for (let index = end - 1; index >= start; index--) {
    let row = visible.get(index);
    if (!row) {
      row = createRow(items[index]);
      row.className = "virtual-card-row";
      row.style.height = `${COLLECTION_ROW_HEIGHT}px`;
      row.setAttribute("aria-rowindex", index + 2);
      for (const cell of row.cells) {
        if (!cell.firstElementChild) cell.title = cell.textContent;
      }
      row.addEventListener("keydown", (event) => {
        if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return;
        const nextIndex = index + (event.shiftKey ? -1 : 1);
        if (nextIndex < 0 || nextIndex >= count || visible.has(nextIndex)) return;
        event.preventDefault();
        const bodyTop = target.getBoundingClientRect().top + window.scrollY;
        window.scrollTo({ top: bodyTop + nextIndex * COLLECTION_ROW_HEIGHT - window.innerHeight / 2, behavior: "instant" });
        renderVirtualWindow(target);
        visible.get(nextIndex)?.querySelector("button").focus();
      });
      visible.set(index, row);
    }
    if (row.nextSibling !== next) next.before(row);
    next = row;
  }
}

function scheduleVirtualWindow() {
  const page = pageFromHash(window.location.hash);
  const target = page === "collection" ? rows
    : page === "types" ? typeRows
    : facetAnalyses[page]?.rows;
  if (!target || collectionFrame !== undefined) return;
  collectionFrame = window.requestAnimationFrame(() => {
    collectionFrame = undefined;
    renderVirtualWindow(target);
  });
}

function createCardRow(item) {
  const row = document.createElement("tr");
  const nameCell = document.createElement("td");
  const detailButton = document.createElement("button");
  detailButton.type = "button";
  detailButton.className = "card-detail-trigger";
  const visibleName = displayedCardName(item);
  detailButton.textContent = visibleName;
  detailButton.title = visibleName;
  detailButton.setAttribute("aria-label", t("Consulter la fiche de {name}", { name: visibleName }));
  detailButton.addEventListener("click", () => showCardDetail(item));
  attachCardPreview(detailButton, item);
  nameCell.append(detailButton);
  row.append(nameCell);
  return row;
}

function createCollectionRow(item) {
  const row = createCardRow(item);
  appendCell(row, displayedSetName(item.setCode));
  appendCell(row, item.collectorNumber);
  appendCell(row, formatCount(item.quantity), "numeric");
  appendCell(row, finishLabel(item.finish));
  appendCell(row, item.rarity ? distributionLabel("rarities", item.rarity) : t("Indisponible"));
  appendCell(row, createColorSymbols(item.colors));
  appendCell(
    row,
    item.manaValue === null ? t("Indisponible") : formatCount(item.manaValue),
    "numeric",
  );
  appendCell(row, formatCurrency(item.priceCents), "price");
  return row;
}

function renderDistribution(kind, entries) {
  for (const list of distributionLists[kind]) {
    list.replaceChildren();
    if (entries.length === 0) {
      const empty = document.createElement("li");
      empty.className = "distribution-empty";
      setUiText(empty, "Aucune donnée disponible.");
      list.append(empty);
      continue;
    }

    const maximum = entries[0].quantity;
    for (const entry of entries) {
      const item = document.createElement("li");
      const label = document.createElement("span");
      const quantity = document.createElement("strong");
      const bar = document.createElement("span");
      const fill = document.createElement("span");
      if (kind === "colors") label.append(createColorSymbols([entry.label]));
      else label.textContent = distributionLabel(kind, entry.label);
      quantity.textContent = formatCount(entry.quantity);
      bar.className = "distribution-bar";
      bar.setAttribute("aria-hidden", "true");
      fill.style.width = `${(entry.quantity / maximum) * 100}%`;
      bar.append(fill);
      item.append(label, quantity, bar);
      list.append(item);
    }
  }
}

function renderChartMessage(target, message) {
  const text = document.createElement("p");
  text.className = "chart-empty";
  text.textContent = t(message);
  target.classList.remove("chart-target--tooltip");
  target.replaceChildren(text);
}

function renderChartEmpty(target) {
  renderChartMessage(target, "Aucune donnée disponible.");
}

function renderDonutChart(
  kind,
  entries,
  target,
  { selectedLabels = [], onSelect = null, showTooltip = false } = {},
) {
  const segments = donutSegmentsFor(kind, entries);
  if (segments.length === 0) {
    renderChartEmpty(target);
    return;
  }

  const total = segments.reduce((sum, entry) => sum + entry.quantity, 0);
  const colors = segments.map((entry, index) => chartColor(kind, entry.label, index));

  const layout = document.createElement("div");
  layout.className = "donut-layout";
  const plot = document.createElement("div");
  plot.className = "donut-plot";
  const svg = document.createElementNS(SVG_NAMESPACE, "svg");
  svg.classList.add("donut-svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("role", onSelect || showTooltip ? "group" : "img");
  svg.setAttribute(
    "aria-label",
    `${t(chartNames[kind])} : ${segments
      .map((entry) => `${distributionLabel(kind, entry.label)} ${formatCount(entry.quantity)}`)
      .join(", ")}`,
  );

  const tooltip = document.createElement("span");
  tooltip.className = "chart-tooltip";
  tooltip.setAttribute("role", "tooltip");
  tooltip.hidden = true;
  let cursor = 0;
  for (const [index, entry] of segments.entries()) {
    const percentage = Math.round((entry.quantity * 10_000) / total);
    const segment = document.createElementNS(SVG_NAMESPACE, "circle");
    segment.classList.add("donut-segment");
    segment.setAttribute("cx", "50");
    segment.setAttribute("cy", "50");
    segment.setAttribute("r", "38");
    segment.setAttribute("pathLength", "100");
    segment.setAttribute("fill", "none");
    segment.setAttribute("stroke", colors[index]);
    segment.setAttribute("stroke-width", "24");
    segment.setAttribute(
      "stroke-dasharray",
      `${(entry.quantity / total) * 100} ${100 - (entry.quantity / total) * 100}`,
    );
    segment.setAttribute("stroke-dashoffset", String(-cursor));
    segment.dataset.chartValue = entry.label;
    cursor += (entry.quantity / total) * 100;

    const tooltipText = `${distributionLabel(kind, entry.label)} · ${formatCount(
      entry.quantity,
    )} · ${formatPercent(percentage)}`;
    if (showTooltip) {
      segment.classList.add("donut-segment--hoverable");
      const show = () => {
        tooltip.textContent = tooltipText;
        tooltip.hidden = false;
      };
      const hide = () => {
        tooltip.hidden = true;
      };
      segment.addEventListener("mouseenter", show);
      segment.addEventListener("mouseleave", hide);
      segment.addEventListener("focus", show);
      segment.addEventListener("blur", hide);
      if (!onSelect) {
        segment.setAttribute("tabindex", "0");
        segment.setAttribute("role", "img");
        segment.setAttribute("aria-label", tooltipText);
      }
    }

    if (onSelect) {
      const selected = selectedLabels.includes(entry.label);
      segment.classList.add("donut-segment--interactive");
      segment.classList.toggle("is-selected", selected);
      segment.classList.toggle("is-muted", selectedLabels.length > 0 && !selected);
      segment.setAttribute("tabindex", "0");
      segment.setAttribute("role", "button");
      segment.setAttribute("aria-pressed", String(selected));
      segment.setAttribute(
        "aria-label",
        `${tooltipText}. ${t(selected ? "Retirer le filtre" : "Filtrer les cartes")}. ${t("Ctrl+clic pour une sélection multiple")}`,
      );
      segment.addEventListener("click", (event) => {
        onSelect(entry.label, event.ctrlKey || event.metaKey);
      });
      segment.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onSelect(entry.label, event.ctrlKey || event.metaKey);
      });
    }
    svg.append(segment);
  }

  const center = document.createElement("span");
  center.className = "donut-center";
  const totalValue = document.createElement("strong");
  totalValue.textContent = formatCount(total);
  const totalLabel = document.createElement("span");
  setUiText(totalLabel, "contributions");
  center.append(totalValue, totalLabel);
  plot.append(svg, center);
  if (showTooltip) plot.append(tooltip);

  const legend = document.createElement("ul");
  legend.className = "chart-legend";
  for (const [index, entry] of segments.entries()) {
    const item = document.createElement("li");
    const swatch = document.createElement("span");
    const label = document.createElement("span");
    const value = document.createElement("strong");
    swatch.className = "chart-swatch";
    swatch.style.background = colors[index];
    swatch.setAttribute("aria-hidden", "true");
    if (kind === "colors") label.append(createColorSymbols([entry.label]));
    else label.textContent = distributionLabel(kind, entry.label);
    value.textContent = `${formatCount(entry.quantity)} · ${formatPercent(
      Math.round((entry.quantity * 10_000) / total),
    )}`;
    const selected = selectedLabels.includes(entry.label);
    item.classList.toggle("is-selected", selected);
    if (onSelect) {
      item.classList.add("chart-legend-entry--interactive");
      item.dataset.chartValue = entry.label;
      item.setAttribute("tabindex", "0");
      item.setAttribute("role", "button");
      item.setAttribute("aria-pressed", String(selected));
      item.setAttribute(
        "aria-label",
        `${distributionLabel(kind, entry.label)}, ${value.textContent}. ${
          t(selected ? "Retirer le filtre" : "Filtrer les cartes")
        }. ${t("Ctrl+clic pour une sélection multiple")}`,
      );
      item.addEventListener("click", (event) => {
        onSelect(entry.label, event.ctrlKey || event.metaKey);
      });
      item.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onSelect(entry.label, event.ctrlKey || event.metaKey);
      });
    }
    item.append(swatch, label, value);
    legend.append(item);
  }

  layout.append(plot, legend);
  target.replaceChildren(layout);
}

function renderManaChart(
  entries,
  target,
  { selectedLabels = [], onSelect = null, showTooltip = false } = {},
) {
  const ordered = orderedManaEntries(entries);
  if (ordered.length === 0) {
    renderChartEmpty(target);
    return;
  }

  const maximum = Math.max(...ordered.map((entry) => entry.quantity));
  const scroll = document.createElement("div");
  scroll.className = "column-chart-scroll";
  const plot = document.createElement("div");
  plot.className = "column-chart";
  plot.setAttribute("role", onSelect || showTooltip ? "group" : "img");
  plot.setAttribute(
    "aria-label",
    `${t("Courbe de mana")} : ${ordered
      .map((entry) => `${entry.label}, ${formatCount(entry.quantity)}`)
      .join(", ")}`,
  );

  const tooltip = document.createElement("span");
  tooltip.className = "chart-tooltip chart-tooltip--column";
  tooltip.setAttribute("role", "tooltip");
  tooltip.hidden = true;
  for (const entry of ordered) {
    const column = document.createElement(onSelect ? "button" : "div");
    column.className = "chart-column";
    column.dataset.chartValue = entry.label;
    const tooltipText = `Mana ${entry.label} · ${formatCount(entry.quantity)}`;
    if (showTooltip) {
      column.classList.add("chart-column--hoverable");
      const show = () => {
        tooltip.textContent = tooltipText;
        tooltip.hidden = false;
      };
      const hide = () => {
        tooltip.hidden = true;
      };
      column.addEventListener("mouseenter", show);
      column.addEventListener("mouseleave", hide);
      column.addEventListener("focus", show);
      column.addEventListener("blur", hide);
      if (!onSelect) {
        column.setAttribute("tabindex", "0");
        column.setAttribute("role", "img");
        column.setAttribute("aria-label", tooltipText);
      }
    }
    if (onSelect) {
      const selected = selectedLabels.includes(entry.label);
      column.type = "button";
      column.setAttribute("aria-pressed", String(selected));
      column.setAttribute(
        "aria-label",
        `${t("Valeur de mana")} ${entry.label}, ${formatCount(entry.quantity)}. ${
          t(selected ? "Retirer le filtre" : "Filtrer les cartes")
        }. ${t("Ctrl+clic pour une sélection multiple")}`,
      );
      column.classList.toggle("is-selected", selected);
      column.classList.toggle("is-muted", selectedLabels.length > 0 && !selected);
      column.addEventListener("click", (event) => {
        onSelect(entry.label, event.ctrlKey || event.metaKey);
      });
    }
    const value = document.createElement("strong");
    value.textContent = formatCount(entry.quantity);
    const track = document.createElement("span");
    track.className = "chart-column-track";
    const fill = document.createElement("span");
    fill.className = "chart-column-fill";
    fill.style.height = `${Math.max((entry.quantity / maximum) * 100, 3)}%`;
    track.append(fill);
    const label = document.createElement("span");
    label.className = "chart-column-label";
    label.textContent = entry.label;
    column.append(value, track, label);
    plot.append(column);
  }

  scroll.append(plot);
  target.classList.toggle("chart-target--tooltip", showTooltip);
  target.replaceChildren(scroll, ...(showTooltip ? [tooltip] : []));
}

function renderFacetAnalysis(kind, entries) {
  const analysis = facetAnalyses[kind];
  analysis.entries = entries;
  analysis.filters.facet = analysis.filters.facet.filter((label) =>
    entries.some((entry) => entry.label === label),
  );
  if (!analysis.baseItems) {
    analysis.baseItems = filterFacetItems(searchableCards, kind, []);
    analysis.manaEntries = overviewDistribution(analysis.baseItems, "manaValues");
  }
  const baseItems = analysis.baseItems;
  analysis.filters.manaValues = analysis.filters.manaValues.filter((label) =>
    analysis.manaEntries.some((entry) => entry.label === label),
  );
  const { facet, manaValues } = analysis.filters;
  const filteredItems = facet.length || manaValues.length
    ? filterFacetItems(baseItems, kind, facet, manaValues)
    : baseItems;
  const metrics = overviewMetrics(filteredItems);
  analysis.metrics.quantity.textContent = formatCount(metrics.totalQuantity);
  analysis.metrics.distinctNames.textContent = formatCount(metrics.distinctNames);
  analysis.metrics.value.textContent = formatCurrency(metrics.totalValueCents);
  renderDonutChart(kind, entries, analysis.target, {
    selectedLabels: analysis.filters.facet,
    showTooltip: true,
    onSelect: (label, additive) => {
      analysis.filters.facet = nextChartSelection(
        analysis.filters.facet,
        label,
        additive,
      );
      renderFacetAnalysis(kind, analysis.entries);
      focusChartValue(analysis.target, label);
    },
  });
  renderManaChart(analysis.manaEntries, analysis.manaTarget, {
    selectedLabels: analysis.filters.manaValues,
    onSelect: (label, additive) => {
      analysis.filters.manaValues = nextChartSelection(
        analysis.filters.manaValues,
        label,
        additive,
      );
      renderFacetAnalysis(kind, analysis.entries);
      focusChartValue(analysis.manaTarget, label);
    },
  });

  if (pageFromHash(window.location.hash) !== kind) return;

  renderAnalysisItems(
    filteredItems,
    analysis.rows,
    analysis.summary,
    "Aucune carte ne correspond à cette sélection.",
  );
  const filters = [];
  if (analysis.filters.facet.length > 0) {
    filters.push(
      analysis.filters.facet
        .map((label) => distributionLabel(kind, label))
        .join(" ou "),
    );
  }
  if (analysis.filters.manaValues.length > 0) {
    filters.push(`mana ${analysis.filters.manaValues.join(" ou ")}`);
  }
  if (filters.length > 0) analysis.summary.textContent += ` · ${filters.join(" · ")}`;
  analysis.reset.hidden = filters.length === 0;
}

function deckInputValue(key) {
  const input = deckNumberInputs.get(key);
  const value = Number(input?.value ?? 0);
  if (!Number.isFinite(value)) return 0;
  return Math.min(Number(input.max), Math.max(Number(input.min), value));
}

function prefillLandBuilder({ basicLandSlots, multicolorLands, coloredCards }) {
  for (const [key, input] of deckNumberInputs) {
    const [kind, color] = key.split("-");
    const value = kind === "lands" ? multicolorLands[color] : kind === "cards" ? coloredCards[color] : basicLandSlots;
    const range = deckRangeInputs.get(key);
    input.dataset.baseMax ??= input.max;
    input.max = range.max = String(Math.max(Number(input.dataset.baseMax), value));
    input.value = range.value = String(value);
  }
  renderDeckBuilder();
}

function renderDeckBuilder() {
  const result = calculateBasicLands({
    basicLandSlots: deckInputValue("basicSlots"),
    multicolorLands: Object.fromEntries(
      DECK_COLOR_CODES.map((color) => [
        color,
        deckInputValue(`lands-${color}`),
      ]),
    ),
    coloredCards: Object.fromEntries(
      DECK_COLOR_CODES.map((color) => [
        color,
        deckInputValue(`cards-${color}`),
      ]),
    ),
  });
  const visibleTotal = DECK_COLOR_CODES.reduce(
    (total, color) => total + Math.max(0, result.recommendations[color]),
    0,
  );
  const segments = [];
  const legendItems = [];

  for (const [index, color] of DECK_COLOR_CODES.entries()) {
    const value = result.recommendations[color];
    const formatted = formatCount(Math.round(value * 10) / 10);
    if (value > 0) {
      const segment = document.createElement("span");
      segment.className = "deck-land-segment";
      segment.style.flexGrow = String(value);
      segment.style.background = chartColor("colors", color, index);
      segment.title = `${t(deckColorNames[color])} : ${formatted}`;
      segments.push(segment);
    }

    const legendItem = document.createElement("li");
    const label = document.createElement("span");
    const amount = document.createElement("strong");
    label.append(createColorSymbols([color]), t(deckColorNames[color]));
    amount.textContent = formatted;
    legendItem.append(label, amount);
    legendItems.push(legendItem);
  }

  deckLandStack.replaceChildren(...segments);
  deckLandStack.setAttribute(
    "aria-label",
    DECK_COLOR_CODES.map(
      (color) =>
        `${t(deckColorNames[color])} ${formatCount(
          Math.round(result.recommendations[color] * 10) / 10,
        )}`,
    ).join(", "),
  );
  deckLandLegend.replaceChildren(...legendItems);
  if (result.totalCards === 0) {
    setUiText(deckLandMessage, "Renseignez au moins une carte avec un coût coloré.");
  } else if (
    DECK_COLOR_CODES.some((color) => result.recommendations[color] < 0)
  ) {
    setUiText(deckLandMessage, "Une valeur négative indique que les terrains multicolores couvrent déjà cette couleur.");
  } else {
    setUiText(deckLandMessage, "{count} terrains de base à répartir · {total} contributions colorées.", {
      count: () => formatCount(deckInputValue("basicSlots")), total: () => formatCount(result.totalCards),
    });
  }
  deckLandStack.classList.toggle("is-empty", visibleTotal === 0);
}

function renderOverviewAnalysis() {
  if (!overviewDashboard) return;
  const activeKinds = Object.keys(overviewChartFilters).filter((kind) => overviewChartFilters[kind].length);
  const hasFilters = activeKinds.length > 0;
  const filteredItems = hasFilters ? filterOverviewItems(searchableCards, overviewChartFilters) : [];
  const metrics = hasFilters
    ? overviewMetrics(filteredItems)
    : overviewDashboard.metrics;
  renderOverviewMetrics(metrics);
  renderMostExpensiveCard(
    hasFilters
      ? mostExpensiveOverviewItem(filteredItems)
      : overviewDashboard.mostExpensiveCard,
  );

  for (const kind of ["colors", "types", "manaValues"]) {
    const target = chartTargets[kind][0];
    const entries = activeKinds.some((active) => active !== kind)
      ? overviewDistribution(filterOverviewItems(searchableCards, overviewChartFilters, kind), kind)
      : overviewDistributionFromTotals(overviewDashboard.distributions[kind], kind);
    const options = {
      selectedLabels: overviewChartFilters[kind],
      showTooltip: true,
      onSelect: (label, additive) => {
        overviewChartFilters[kind] = nextChartSelection(
          overviewChartFilters[kind],
          label,
          additive,
        );
        renderOverviewAnalysis();
        focusChartValue(target, label);
      },
    };
    if (kind === "manaValues") renderManaChart(entries, target, options);
    else renderDonutChart(kind, entries, target, options);
  }

  resetOverviewChartFilters.hidden = !hasFilters;
  setUiText(overviewFilterSummary, hasFilters
    ? () => countText(metrics.totalQuantity, "{count} carte dans la sélection", "{count} cartes dans la sélection", formatCount(metrics.totalQuantity))
    : "Cliquez sur un graphique pour filtrer toute la vue.");
  overviewDashboard.dirty = false;
}

function renderTypeOptions(entries) {
  const selected = typeSelect.value;
  const selectableEntries = selectableTypeEntries(entries);
  typeSelect.replaceChildren();
  for (const entry of selectableEntries) {
    const option = document.createElement("option");
    option.value = entry.label;
    option.textContent = `${distributionLabel("types", entry.label)} · ${formatCount(entry.quantity)}`;
    typeSelect.append(option);
  }

  if (selectableEntries.length === 0) {
    const option = document.createElement("option");
    option.value = "";
    setUiText(option, "Aucun type disponible");
    typeSelect.append(option);
    typeSelect.disabled = true;
    return;
  }

  if (selectableEntries.some((entry) => entry.label === selected)) {
    typeSelect.value = selected;
  }
  typeSelect.disabled = false;
}

function renderAnalysisItems(items, rowsTarget, summaryTarget, emptyMessage) {
  const groupedItems = groupCardPrintings(items);
  summaryTarget.textContent = countText(groupedItems.length, "{count} impression", "{count} impressions", formatCount(groupedItems.length));
  const context = { groupedItems, emptyMessage };
  analysisContexts.set(rowsTarget, context);
  renderSortedAnalysisRows(rowsTarget, context);
}

function renderSortedAnalysisRows(target, { groupedItems, emptyMessage }) {
  const items = sortCards(groupedItems, sortStateFor(target), setReleaseDates);
  renderVirtualTable(target, items, createAnalysisRow, emptyMessage);
}

function createAnalysisRow(item) {
  const row = createCardRow(item);
  appendCell(row, displayedSetName(item.setCode));
  appendCell(row, formatCount(item.quantity), "numeric");
  appendCell(row, createColorSymbols(item.colors));
  appendCell(
    row,
    item.manaValue === null ? t("Indisponible") : formatCount(item.manaValue),
    "numeric",
  );
  return row;
}

function renderTypeItems(items) {
  renderAnalysisItems(
    items,
    typeRows,
    typeResultSummary,
    "Aucune carte pour ce type.",
  );
}

function clearTypeChartFilters() {
  typeChartFilters.colors = [];
  typeChartFilters.manaValues = [];
}

function focusChartValue(target, label) {
  window.requestAnimationFrame(() => {
    const control = [...target.querySelectorAll("[data-chart-value]")].find(
      (element) => element.dataset.chartValue === label,
    );
    control?.focus();
  });
}

function renderTypeAnalysisResults() {
  if (!typeAnalysis) return;
  renderDonutChart("colors", typeAnalysis.colors, typeChartTargets.colors, {
    selectedLabels: typeChartFilters.colors,
    showTooltip: true,
    onSelect: (label, additive) => {
      typeChartFilters.colors = nextChartSelection(
        typeChartFilters.colors,
        label,
        additive,
      );
      renderTypeAnalysisResults();
      focusChartValue(typeChartTargets.colors, label);
    },
  });
  renderManaChart(typeAnalysis.manaValues, typeChartTargets.manaValues, {
    selectedLabels: typeChartFilters.manaValues,
    onSelect: (label, additive) => {
      typeChartFilters.manaValues = nextChartSelection(
        typeChartFilters.manaValues,
        label,
        additive,
      );
      renderTypeAnalysisResults();
      focusChartValue(typeChartTargets.manaValues, label);
    },
  });

  const filters = [];
  if (typeChartFilters.colors.length > 0) {
    filters.push(
      typeChartFilters.colors
        .map((color) => distributionLabel("colors", color))
        .join(` ${t("ou")} `),
    );
  }
  if (typeChartFilters.manaValues.length > 0) {
    filters.push(`${t("Valeur de mana")} ${typeChartFilters.manaValues.join(` ${t("ou")} `)}`);
  }
  const items = filterTypeItems(typeAnalysis.items, typeChartFilters);
  renderTypeMetrics(items);
  renderTypeItems(items);
  if (filters.length > 0) {
    typeResultSummary.textContent += ` · ${filters.join(" · ")}`;
  }
  resetTypeChartFilters.hidden = filters.length === 0;
  typeAnalysisStatus.textContent = filters.length
    ? t("{count} impressions affichées, filtres {filters}", { count: formatCount(items.length), filters: filters.join(", ") })
    : t("Analyse {type} chargée", { type: distributionLabel("types", typeAnalysis.selectedType) });
}

function renderTypeMetrics(items) {
  const metrics = overviewMetrics(items);
  document.querySelector("#type-metric-quantity").textContent = formatCount(metrics.totalQuantity);
  document.querySelector("#type-metric-distinct-names").textContent = formatCount(metrics.distinctNames);
  document.querySelector("#type-metric-value").textContent = formatCurrency(metrics.totalValueCents);
}

function setTypeAnalysisLoading() {
  typeAnalysis = undefined;
  clearTypeChartFilters();
  resetTypeChartFilters.hidden = true;
  typeSelect.disabled = true;
  typeAnalysisError.hidden = true;
  setUiText(typeAnalysisStatus, "Actualisation de l’analyse par type");
  document.querySelector("#type-metric-quantity").textContent = "…";
  document.querySelector("#type-metric-distinct-names").textContent = "…";
  document.querySelector("#type-metric-value").textContent = "…";
  setUiText(typeResultSummary, "Chargement…");
  renderChartMessage(typeChartTargets.colors, "Chargement…");
  renderChartMessage(typeChartTargets.manaValues, "Chargement…");
  virtualTables.delete(typeRows);
  renderEmptyCardRows(typeRows, 5, "Chargement des cartes…");
}

async function loadTypeAnalysis() {
  typeAnalysisPending = false;
  const request = ++typeAnalysisRequest;
  const cardType = typeSelect.value;
  if (!cardType) {
    typeAnalysis = undefined;
    clearTypeChartFilters();
    resetTypeChartFilters.hidden = true;
    typeAnalysisError.hidden = true;
    setUiText(typeAnalysisStatus, "Aucun type disponible");
    renderChartEmpty(typeChartTargets.colors);
    renderChartEmpty(typeChartTargets.manaValues);
    renderTypeMetrics([]);
    renderTypeItems([]);
    return;
  }

  setTypeAnalysisLoading();
  try {
    if (!invoke) throw new Error("L’interface doit être ouverte depuis l’application DicoMTG.");
    const analysis = collectionSnapshotCurrent
      ? typeAnalysisFromCards(searchableCards, cardType)
      : await invoke("load_type_analysis", { cardType });
    if (request !== typeAnalysisRequest) return;
    typeAnalysis = analysis;
    renderTypeAnalysisResults();
  } catch (error) {
    if (request !== typeAnalysisRequest) return;
    typeAnalysis = undefined;
    typeAnalysisError.textContent = String(error);
    typeAnalysisError.hidden = false;
    renderChartMessage(typeChartTargets.colors, "Analyse indisponible.");
    renderChartMessage(typeChartTargets.manaValues, "Analyse indisponible.");
    renderTypeItems([]);
  } finally {
    if (request === typeAnalysisRequest) {
      typeSelect.disabled = typeSelect.options.length === 0;
    }
  }
}

function renderDistributions(distributions) {
  for (const kind of Object.keys(distributionLists)) {
    renderDistribution(kind, distributions[kind]);
  }
  for (const kind of facetKinds) {
    facetAnalyses[kind].entries = distributions[kind];
  }
}

function resetImportSource() {
  selectedImportFile = undefined;
  fileInput.value = "";
  collectionUrlInput.value = "";
  setUiText(collectionFileStatus, "Aucun fichier sélectionné.");
  collectionDropZone.classList.remove("is-dragging");
}

function selectImportFile(file) {
  if (!file || importButton.disabled) return;
  selectedImportFile = file;
  collectionUrlInput.value = "";
  collectionFileStatus.textContent = file.name;
  clearImportError();
}

function setCollectionImportMode(collection) {
  collectionUpdateTarget = collection;
  setUiText(importTitle, collection ? "Mettre à jour « {name} »" : "Ajouter une collection", {
    name: collection?.name,
  });
  collectionNameInput.value = collection?.name ?? "";
  cancelCollectionUpdateButton.hidden = !collection;
  resetImportSource();
  collectionUrlInput.value = collection?.driveUrl ?? "";
  clearImportError();
  importResult.hidden = true;
  setImportLoading(false);
  if (collection) {
    importTitle.scrollIntoView({ block: "center" });
    collectionNameInput.focus();
  }
}

function showManagedCollectionsError(message) {
  managedCollectionsError.textContent = message;
  managedCollectionsError.hidden = false;
}

function clearManagedCollectionsError() {
  managedCollectionsError.textContent = "";
  managedCollectionsError.hidden = true;
}

function renderManagedCollections() {
  managedCollectionsList.replaceChildren();
  if (managedCollections.length === 0) {
    const empty = document.createElement("p");
    empty.className = "managed-collections-empty";
    setUiText(empty, "Aucune collection enregistrée.");
    managedCollectionsList.append(empty);
    return;
  }

  for (const collection of managedCollections) {
    const row = document.createElement("article");
    row.className = "managed-collection";
    row.setAttribute("role", "listitem");

    const choice = document.createElement("label");
    choice.className = "managed-collection-choice";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = collection.selected;
    const copy = document.createElement("span");
    const name = document.createElement("strong");
    name.className = "managed-collection-name";
    name.textContent = collection.name;
    const meta = document.createElement("span");
    meta.className = "managed-collection-meta";
    setUiText(meta, () => countText(collection.totalQuantity, "{count} carte", "{count} cartes", formatCount(collection.totalQuantity)));
    copy.append(name, meta);
    choice.append(checkbox, copy);

    const actions = document.createElement("div");
    actions.className = "managed-collection-actions";
    const update = document.createElement("button");
    update.type = "button";
    setUiText(update, "Mettre à jour");
    const remove = document.createElement("button");
    remove.type = "button";
    setUiText(remove, "Supprimer");
    actions.append(update, remove);
    row.append(choice, actions);
    managedCollectionsList.append(row);

    checkbox.addEventListener("change", async () => {
      checkbox.disabled = true;
      clearManagedCollectionsError();
      try {
        if (!invoke) throw new Error("L’interface doit être ouverte depuis l’application DicoMTG.");
        await invoke("set_collection_selected", {
          collectionId: collection.id,
          selected: checkbox.checked,
        });
        collection.selected = checkbox.checked;
        setUiText(managedCollectionsStatus, checkbox.checked
          ? "Collection « {name} » incluse." : "Collection « {name} » masquée.", { name: collection.name });
        await loadDashboard(true);
      } catch (error) {
        checkbox.checked = !checkbox.checked;
        showManagedCollectionsError(String(error));
      } finally {
        checkbox.disabled = false;
      }
    });

    remove.addEventListener("click", async () => {
      if (importButton.disabled || !window.confirm(
        t("Supprimer définitivement « {name} » et ses cartes importées de DicoMTG ?", { name: collection.name }),
      )) return;
      remove.disabled = update.disabled = checkbox.disabled = true;
      clearManagedCollectionsError();
      try {
        if (!invoke) throw new Error("L’interface doit être ouverte depuis l’application DicoMTG.");
        await invoke("delete_collection", { collectionId: collection.id });
        collectionSnapshotCurrent = false;
        if (collectionUpdateTarget?.id === collection.id) {
          setCollectionImportMode(undefined);
        }
        setUiText(managedCollectionsStatus, "Collection « {name} » supprimée.", { name: collection.name });
        await loadManagedCollections();
        await loadDashboard(true);
      } catch (error) {
        showManagedCollectionsError(String(error));
      } finally {
        remove.disabled = update.disabled = checkbox.disabled = false;
      }
    });

    update.addEventListener("click", () => {
      if (!importButton.disabled) setCollectionImportMode(collection);
    });
  }
}

async function loadManagedCollections() {
  clearManagedCollectionsError();
  try {
    if (!invoke) throw new Error("L’interface doit être ouverte depuis l’application DicoMTG.");
    managedCollections = await invoke("list_collections");
    renderManagedCollections();
  } catch (error) {
    showManagedCollectionsError(String(error));
  }
}

function renderImportResult(summary) {
  setUiText(importSummary, () => formatImportSummary(summary));
  importIssueList.replaceChildren();
  for (const issue of summary.issues) {
    const item = document.createElement("li");
    setUiText(item, "Ligne {line} — {reason}", { line: () => formatCount(issue.line), reason: issue.reason });
    importIssueList.append(item);
  }
  importIssues.hidden = summary.issues.length === 0;
  importResult.hidden = false;
}

function diagnosticEmpty(message) {
  const item = document.createElement("li");
  item.className = "diagnostic-empty";
  setUiText(item, message);
  return item;
}

function renderDiagnostics(diagnostics) {
  setUiText(diagnosticsSummary, () => formatDiagnosticsSummary(diagnostics));
  invalidCount.textContent = formatCount(diagnostics.invalidRows.length);
  unresolvedCount.textContent = formatCount(diagnostics.unresolvedRows.length);
  invalidDiagnostics.replaceChildren();
  unresolvedDiagnostics.replaceChildren();

  if (diagnostics.invalidRows.length === 0) {
    invalidDiagnostics.append(diagnosticEmpty("Aucune ligne invalide."));
  }
  for (const issue of diagnostics.invalidRows) {
    const item = document.createElement("li");
    setUiText(item, "Ligne {line} — {reason}", { line: () => formatCount(issue.line), reason: issue.reason });
    invalidDiagnostics.append(item);
  }

  if (diagnostics.unresolvedRows.length === 0) {
    unresolvedDiagnostics.append(diagnosticEmpty("Aucune carte à vérifier."));
  }
  for (const row of diagnostics.unresolvedRows) {
    const item = document.createElement("li");
    const title = document.createElement("strong");
    setUiText(title, () => displayedCardName(row));
    const metadata = document.createElement("p");
    setUiText(metadata, () => [
      row.setCode, row.collectorNumber, t("quantité {count}", { count: formatCount(row.quantity) }),
      row.language ? t("langue {language}", { language: row.language }) : "",
      row.printing ? t("finition {finish}", { finish: row.printing }) : "", statusLabel(row.status),
    ].filter(Boolean).join(" · "));
    item.append(title, metadata);
    if (row.candidateUuids.length > 0) {
      const candidates = document.createElement("p");
      candidates.className = "diagnostic-candidates";
      setUiText(candidates, "Candidats : {ids}", { ids: row.candidateUuids.join(", ") });
      item.append(candidates);
    }
    unresolvedDiagnostics.append(item);
  }
}

async function loadDashboard(refreshSearchIndex = false) {
  const request = ++dashboardRequest;
  if (refreshSearchIndex) collectionSnapshotCurrent = false;
  clearError();
  setLoading(true);
  setUiText(statusRegion, "Chargement de la collection");
  try {
    if (!invoke) throw new Error("L’interface doit être ouverte depuis l’application DicoMTG.");
    const dashboard = await invoke("load_dashboard", { query: { search: "", colors: [], rarities: [] } });
    if (request !== dashboardRequest) return false;
    setReleaseDates = dashboard.setReleaseDates ?? {};
    const labelsCurrent = acceptGameLocalizations(dashboard);
    cardDetailLanguageDirty = !!openedCardDetail;
    updateSearchableCards(dashboard.items);
    renderMetrics(dashboard.metrics);
    overviewDashboard = {
      metrics: dashboard.metrics,
      mostExpensiveCard: dashboard.mostExpensiveCard,
      distributions: dashboard.distributions,
      dirty: true,
    };
    renderDistributions(dashboard.distributions);
    renderTypeOptions(dashboard.distributions.types);
    typeAnalysisPending = true;
    typeAnalysisRequest += 1;
    renderCollectionFilterResults();
    const page = pageFromHash(window.location.hash);
    if (refreshSearchIndex) deckWorkspace.invalidate(page === "deck");
    if (page !== "collection") {
      virtualTables.delete(rows);
      rows.replaceChildren();
    }
    if (page !== "types") {
      typeAnalysis = undefined;
      virtualTables.delete(typeRows);
      typeRows.replaceChildren();
      analysisContexts.delete(typeRows);
    }
    renderActiveCollectionPage(page);
    dashboardDiagnostics = dashboard.diagnostics;
    renderDiagnostics(dashboardDiagnostics);
    if (!labelsCurrent) void refreshDisplayedLocalizations().catch(console.warn);
    setUiText(statusRegion, "Collection chargée");
    return true;
  } catch (error) {
    if (request === dashboardRequest) showError(String(error));
    return false;
  } finally {
    if (request === dashboardRequest) setLoading(false);
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  appliedCardFilters = currentQuery();
  renderCollectionFilterResults();
  renderActiveCollectionPage("collection");
});

exactCardColors.addEventListener("change", () => {
  cardColorMode.value = exactCardColors.checked ? "exact" : "includes";
  setUiText(exactCardColorsLabel, "Exactement ces couleurs");
});

cardColorMode.addEventListener("change", () => {
  exactCardColors.checked = cardColorMode.value === "exact";
  exactCardColors.indeterminate = cardColorMode.value === "atMost";
  setUiText(exactCardColorsLabel, exactCardColors.indeterminate ? "Au maximum ces couleurs" : "Exactement ces couleurs");
});

cardFiltersAdvanced.addEventListener("toggle", refreshCardFilterOptions);

collectionSearch.addEventListener("input", refreshNameSuggestions);
collectionSearch.addEventListener("focus", refreshNameSuggestions);
cardDetailSearch.addEventListener("input", () => {
  catalogSearchSubmission++;
  cardDetailSearchError.hidden = true;
  refreshDetailSuggestions();
});
cardDetailSearch.addEventListener("focus", refreshDetailSuggestions);
cardDetailSearchForm.addEventListener("submit", submitCardDetailSearch);

resetOverviewChartFilters.addEventListener("click", () => {
  overviewChartFilters.colors = [];
  overviewChartFilters.types = [];
  overviewChartFilters.manaValues = [];
  renderOverviewAnalysis();
  chartTargets.colors[0].querySelector("[data-chart-value]")?.focus();
});

typeSelect.addEventListener("change", loadTypeAnalysis);
resetTypeChartFilters.addEventListener("click", () => {
  clearTypeChartFilters();
  renderTypeAnalysisResults();
  typeSelect.focus();
});
for (const kind of facetKinds) {
  const analysis = facetAnalyses[kind];
  analysis.reset.addEventListener("click", () => {
    analysis.filters.facet = [];
    analysis.filters.manaValues = [];
    renderFacetAnalysis(kind, analysis.entries);
    const firstLabel = analysis.entries[0]?.label;
    if (firstLabel) focusChartValue(analysis.target, firstLabel);
  });
}

fileInput.addEventListener("change", () => {
  selectImportFile(fileInput.files?.item(0));
});

collectionUrlInput.addEventListener("input", () => {
  if (!collectionUrlInput.value.trim()) return;
  selectedImportFile = undefined;
  fileInput.value = "";
  setUiText(collectionFileStatus, "Aucun fichier sélectionné.");
  clearImportError();
});

for (const eventName of ["dragenter", "dragover"]) {
  collectionDropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    collectionDropZone.classList.add("is-dragging");
  });
}
collectionDropZone.addEventListener("dragleave", () => {
  collectionDropZone.classList.remove("is-dragging");
});
collectionDropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  collectionDropZone.classList.remove("is-dragging");
  selectImportFile(event.dataTransfer?.files?.item(0));
});

cancelCollectionUpdateButton.addEventListener("click", () => {
  setCollectionImportMode(undefined);
  collectionNameInput.focus();
});

importForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (importInProgress || appUpdater.installing || importButton.disabled) return;
  clearImportError();
  importResult.hidden = true;
  const name = collectionNameInput.value.trim();
  const target = collectionUpdateTarget;
  const file = selectedImportFile;
  const url = collectionUrlInput.value.trim();
  const reimport = Boolean(file || url);
  if (!name) {
    showImportError("Donnez un nom à la collection.");
    collectionNameInput.focus();
    return;
  }
  if (!target && !reimport) {
    showImportError("Choisissez, déposez ou indiquez un export CSV DragonShield ou Sorted.");
    return;
  }

  importInProgress = true;
  setImportLoading(true, reimport);
  setUiText(statusRegion, reimport ? "Import de la collection" : "Enregistrement du nom");
  try {
    if (!invoke) throw new Error("L’interface doit être ouverte depuis l’application DicoMTG.");
    const sourceUrl = reimport && !file ? url : null;
    const csv = reimport ? (file ? await file.text() : await invoke("download_collection_csv", { url })) : null;
    const summary = target
      ? await invoke("update_collection", {
          collectionId: target.id,
          name, csv, sourceUrl,
        })
      : await invoke("create_collection", { name, csv, sourceUrl });
    if (summary) collectionSnapshotCurrent = false;
    await loadManagedCollections();
    const refreshed = !summary || await loadDashboard(true);
    setCollectionImportMode(undefined);
    if (summary) renderImportResult(summary);
    else {
      setUiText(importSummary, "Nom enregistré : « {name} ».", { name });
      importIssues.hidden = true;
    }
    importResult.hidden = false;
    if (refreshed) setUiText(statusRegion, summary ? "Import terminé" : "Nom enregistré");
  } catch (error) {
    showImportError(String(error));
  } finally {
    importInProgress = false;
    setImportLoading(false);
  }
});

function todayLocalIso() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

async function refreshReferenceData(force) {
  if (appUpdater.installing || referenceButton.disabled) return;
  clearReferenceError();
  referenceResult.hidden = true;
  setReferenceLoading(true);
  setUiText(statusRegion, "Actualisation des données de référence");
  try {
    if (!invoke) throw new Error("L’interface doit être ouverte depuis l’application DicoMTG.");
    const catalogReady = new tauriCore.Channel();
    catalogReady.onmessage = () => { void refreshCardDetailEdhrecStats?.(); };
    const summary = await invoke("update_reference_data", {
      localDate: todayLocalIso(),
      force,
      catalogReady,
    });
    setUiText(referenceResult, () => formatReferenceUpdate(summary));
    referenceResult.hidden = false;
    if (summary.status === "updated" && (await loadDashboard(true))) {
      setUiText(statusRegion, "Données de référence actualisées");
    } else if (summary.status === "current") {
      if (summary.setDatesInitialized) await loadDashboard();
      setUiText(statusRegion, "Données de référence à jour");
    }
  } catch (error) {
    await loadDashboard(true);
    showReferenceError(String(error));
  } finally {
    setReferenceLoading(false);
  }
}

referenceButton.addEventListener("click", () => {
  refreshReferenceData(true);
  void refreshGameLocalization(true);
});

let localizationRefreshing = false;

function acceptGameLocalizations(labels) {
  const revision = labels.localizationRevision ?? 0;
  if (revision < localizationRevision) return false;
  localizationRevision = revision;
  setGameLocalizations(labels.localizedNames, labels.localizedSets);
  return true;
}

function invalidateLocalizedViews() {
  invalidateCardSearchControls();
  collectionRowsDirty = true;
  for (const kind of facetKinds) analysisLabelsDirty.add(kind);
  analysisLabelsDirty.add("types");
  cardDetailLanguageDirty = !!openedCardDetail;
  if (overviewDashboard) overviewDashboard.dirty = true;
}

async function refreshDisplayedLocalizations() {
  let cards;
  let labels;
  do {
    cards = searchableCards;
    labels = await invoke("load_game_localizations", {
      names: [...new Set(cards.map(({ name }) => name))],
    });
  } while (cards !== searchableCards);
  if (!acceptGameLocalizations(labels)) return;

  invalidateLocalizedViews();
  if (appliedCardFilters?.name) renderCollectionFilterResults();
  if (dashboardDiagnostics) renderDiagnostics(dashboardDiagnostics);
  const page = pageFromHash(window.location.hash);
  deckWorkspace.invalidate(page === "deck");
  renderActiveCollectionPage(page);
}

async function refreshGameLocalization(force) {
  if (!invoke || localizationRefreshing) return;
  localizationRefreshing = true;
  const progressTimer = window.setTimeout(() => {
    cardLanguageStatus.hidden = false;
    setUiText(cardLanguageStatus, "Actualisation des noms officiels…");
  }, 250);
  try {
    if (await invoke("refresh_game_localization", { force })) {
      await refreshDisplayedLocalizations();
    }
    cardLanguageStatus.hidden = true;
  } catch {
    cardLanguageStatus.hidden = false;
    setUiText(cardLanguageStatus, "Les noms officiels n’ont pas pu être actualisés. Vous pouvez réessayer avec Actualiser.");
  } finally {
    window.clearTimeout(progressTimer);
    localizationRefreshing = false;
  }
}

cardLanguageSelect.replaceChildren(...Object.entries(CARD_LANGUAGES).map(([code, label]) =>
  new Option(label, code)));
cardLanguageSelect.value = cardLanguage();
cardLanguageSelect.addEventListener("change", () => {
  if (cardLanguageSelect.value === cardLanguage()) return;
  const page = pageFromHash(window.location.hash);
  setCardLanguage(cardLanguageSelect.value);
  localStorage.setItem("dicomtg-card-language", cardLanguage());
  refreshInterfaceLanguage(document.documentElement);
  document.title = `${pageElements.get(page).dataset.pageTitle} · DicoMTG`;
  invalidateLocalizedViews();
  if (overviewDashboard) {
    renderMetrics(overviewDashboard.metrics);
    renderDistributions(overviewDashboard.distributions);
    renderTypeOptions(overviewDashboard.distributions.types);
  }
  renderDeckBuilder();
  renderActiveCollectionPage(page);
  deckWorkspace.languageChanged();
});

clearImageCacheButton.addEventListener("click", async () => {
  imageCacheError.hidden = true;
  clearImageCacheButton.disabled = true;
  setUiText(clearImageCacheButton, "Vidage…");
  try {
    if (!invoke) throw new Error("L’interface doit être ouverte depuis l’application DicoMTG.");
    renderImageCacheStats(await invoke("clear_image_cache"));
    setUiText(statusRegion, "Cache des illustrations vidé");
  } catch (error) {
    imageCacheError.textContent = String(error);
    imageCacheError.hidden = false;
    clearImageCacheButton.disabled = false;
  } finally {
    setUiText(clearImageCacheButton, "Vider le cache");
  }
});

for (const [key, input] of deckNumberInputs) {
  input.addEventListener("input", () => {
    const range = deckRangeInputs.get(key);
    input.value = String(deckInputValue(key));
    if (range) range.value = input.value;
    renderDeckBuilder();
  });
}
for (const [key, input] of deckRangeInputs) {
  input.addEventListener("input", () => {
    deckNumberInputs.get(key).value = input.value;
    renderDeckBuilder();
  });
}

window.addEventListener("hashchange", routeFromLocation);
window.addEventListener("resize", hideCardPreview);
window.addEventListener("scroll", hideCardPreview, true);
window.addEventListener("resize", scheduleVirtualWindow);
window.addEventListener("scroll", scheduleVirtualWindow, { passive: true });
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") hideCardPreview();
});
for (const target of document.querySelectorAll("[data-mana-symbol]")) {
  target.replaceWith(createManaSymbolText(target.dataset.manaSymbol));
}
initializeSortableTables();
initializeInterfaceLanguage(document.documentElement);
initializeTableExports();
renderDeckBuilder();
routeFromLocation();
setCollectionImportMode(undefined);
loadManagedCollections();
const appUpdater = setupAppUpdater(
  window.__TAURI__?.core,
  () => importInProgress || referenceButton.disabled || localizationRefreshing,
);
deckWorkspace.preload();
loadDashboard(true).then((loaded) => {
  if (loaded) {
    refreshReferenceData(false);
    void refreshGameLocalization(false);
  }
  void appUpdater.check();
});
