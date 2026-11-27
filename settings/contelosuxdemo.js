// Pilot contelosuxdemo: Workspace-IDs wie settings/custom.js, alle Module gebucht. Im Repo für das Google-Hosting
// (Umgebungsvariable SETTINGS=contelosuxdemo.js); nur IDs und Feldnamen, keine Zugangsdaten (27.11.2026).
// Plan docs/platform/PLAN-platform.md §10. IDs geprüft am 25.11.2026 (fm_workspaces, fm_fields 57).
const custom = require('./custom.js');

module.exports = Object.assign({}, custom, {
    modules : ['core', 'bom', 'change-quality', 'service', 'iot', 'supplier', 'product', 'integration', 'assistant', 'admin', 'feige-variants', 'visiconsult-mep'],   // visiconsult-mep zum Testen freigeschaltet (26.11.2026)
    common  : Object.assign({}, custom.common, {
        // 76/77 sind in diesem Mandanten "Design Reviews_old"; aktiv sind 307/308
        // equipments/equipmentServices/serializedItems: Standard 280/284/282 gibt es hier nicht; gleiche Felder in Assets 904, Asset Services 907, Asset Items 906 (geprüft 26.11.2026, docs/platform/WORKSPACE-CHECK-contelosuxdemo-2026-11-26.md)
        workspaceIds : Object.assign({}, (custom.common || {}).workspaceIds, { designReviews : 307, designReviewTasks : 308, leanChangeOrders : 1033,
                                                                             equipments : 904, equipmentServices : 907, serializedItems : 906 }),
        // Vollständige Liste (Arrays werden beim Zusammenführen ersetzt): Standard aus settings.js + Asset aus Item (Design-Review 26.11.2026).
        // Freigaben nur noch per Lean Change Order (PLAN-freigabe.md F2, B9): Change Request/Change Order werden hier nicht angeboten.
        startActions : [
            { id : 'pr-item', title : 'Problem Report zu diesem Item' , from : ['items'], to : 'problemReports', field : 'AFFECTED_ITEM', link : { many : 'LINKEDITEMS' }, imageFields : ['IMAGE_1', 'IMAGE_2', 'IMAGE_3'], module : 'change-quality' },
            { id : 'dr-item', title : 'Design Review zu diesem Item'  , from : ['items'], to : 'designReviews' , field : 'ITEM'         , module : 'change-quality' },
            { id : 'lco-release', kind : 'release', title : 'Freigeben …', from : ['items'], to : 'leanChangeOrders', module : 'change-quality' },
            { id : 'asset-item', title : 'Asset aus diesem Item', from : ['items'], to : 'assets', field : 'ENGINEERING_BOM', module : 'service' }
        ]
    }),
    applications : Object.assign({}, custom.applications, {
        // Mandant hat das Datumsfeld als LST_MBOM_SYNC (Items 57), nicht LAST_MBOM_SYNC (geprüft 26.11.2026)
        mbom : { workspaceEBOM : { fieldIDs : { lastMBOMSync : 'LST_MBOM_SYNC' } }, workspaceMBOM : { fieldIDs : { lastMBOMSync : 'LST_MBOM_SYNC' } } },
        // M/E-Apps (VisiConsult): Assets (904) führen die mechanische Stückliste als ENGINEERING_BOM, MECHANICAL_BOM gibt es hier nicht (geprüft 26.11.2026)
        mep : { wsContext : { fieldIds : { mcad : 'ENGINEERING_BOM' } } },
        // Forma-Konto cbe141… (Projekt Seaport Civic Center) liegt in EMEA (geprüft 27.11.2026)
        formaIssues : { region : 'EMEA' },
        // Grid der Serial Numbers (901) heißt SERIAL_NUMBER, ITEM_NUMBER gibt es dort nicht; ITEM_TITLE ist vorhanden
        // Lagerstatus im Service-Portal ist im Autodesk-Code ausgewürfelt (Math.random, service.js setSparePartStockStatus):
        // aus, bis es eine echte Bestandsquelle gibt (z. B. Dolibarr), PLAN-integration Schritt 6, 27.11.2026
        service : { serialNumbers : { tableColumns : ['ID', 'STATUS', 'SERIAL_NUMBER', 'NUMBER', 'ITEM_TITLE', 'ITEM_REV', 'LOCATION', 'SUPPLIER', 'PREVIOUS_SERIAL', 'INSTANCE_ID', 'INSTANCE_PATH'] },
                    applicationFeatures : { showStock : false } },
        home : { stockField : null,
            // Team-Vorlagen der Startseite (PLAN-mein-dashboard.md Stufe 4): Team aus People (88) über USER_ACCOUNT, sonst erste passende Gruppe
            teams : { workspaceId : 88, accountField : 'USER_ACCOUNT', teamField : 'TEAM', leaderField : 'TEAM_LEADER',
                      groups : ['Engineering', 'Quality', 'Manufacturing', 'Procurement', 'Service', 'Sales & Marketing', 'Product Management', 'Operations'] },
            agent : { memoryFields : { summary : 'AI_MEMORY_SUMMARY', source : 'AI_MEMORY_SOURCE', version : 'AI_MEMORY_VERSION', updated : 'AI_MEMORY_LAST_UPDATED' },
                      // About me: Datensatz in People (88) über USER_ACCOUNT, nur berufliche Felder (Plan docs/platform/PLAN-gedaechtnis.md)
                      aboutMe : { workspaceId : 88, accountField : 'USER_ACCOUNT', fields : ['TEAM', 'BUSINESS_UNIT', 'COMPANY', 'SKILLS', 'EXPERIENCE'] },
                      // Vorschlagbare Felder (26.11.2026, PLAN-vorbefuellen.md V5): technische Daten, mit Quelle belegbar; nie Kennungen, PDM-, ERP-, Klassifizierungs-, Hilfs- oder Zuständigkeitsfelder; DIMENSIONS ist eine Formel aus LENGTH/WIDTH/HEIGHT
                      editableFields : { items : ['DESCRIPTION', 'MATERIAL', 'MANUFACTURER_PN', 'ITEM_WEIGHT', 'UNIT_OF_WEIGHT', 'UNIT_OF_MEASURE',
                                                  'LENGTH', 'WIDTH', 'HEIGHT', 'COATING', 'OBERFLAECHENBEHANDLUNG1', 'MATERIALART',
                                                  'TECHNICAL_DESCRIPTION', 'TECHNISCHE_BENENNUNG',
                                                  'AI_MEMORY_SUMMARY', 'AI_MEMORY_SOURCE', 'AI_MEMORY_VERSION', 'AI_MEMORY_LAST_UPDATED'] } },
            quality : { workspaces : { items : { bomViewId : 1542 } } },
            // Freigabe-Assistent (PLAN-freigabe.md B4/B5, S0): Übergänge je Quellzustand, Revision als Buchstaben, Änderungen im Code gesperrt bis B5a gebaut
            release : { workspace : 'leanChangeOrders', revisionScheme : 'letters', maxItems : 200,
                        transitions : { 'Unreleased' : 14, 'Pre-Release' : 3, 'Released' : 15, 'Production' : 4 }, direct : 1778,
                        inputs : ['TITLE', 'DESCRIPTION'] } }   // bomViewId 1542 = Sicht "Tree Navigator"; stockField 'LAGERBESTAND' (Feld angelegt 25.11.2026) erst mit verlässlicher ERP-Anbindung setzen
    })
});
