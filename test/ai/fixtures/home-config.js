// Startseite /home mit PLM-Assistent (Contelos). Plan: claude/PLAN-home-agent.md
// Feld-IDs und BOM-Sicht für contelosvies geprüft am 25.11.2026 (fm_fields 57, /views/5).

module.exports = {

    // Viewer: nur drehen, zoomen, explodieren, einpassen
    viewerFeatures : {
        contextMenu  : false, cube       : false, orbit       : true,  firstPerson : false,
        camera       : false, measure    : false, section     : false, explodedView : true,
        modelBrowser : false, properties : false, settings    : false, fullscreen   : false,
        markup       : false, tags       : false, listViews   : false, hide         : false,
        ghosting     : false, highlight  : false, single      : false, fitToView    : true
    },

    // Viewer nur in diesen Workspaces (Items, Products, Assets, Asset Items)
    viewerWorkspaces : [57, 95, 277, 278],

    // Passende Extensions je Workspace-ID; nur Apps, die dmsId als Kontext lesen
    extensions : {
        57  : ['explorer', 'impactanalysis', 'compare', 'mbom', 'classes', 'portal'],
        95  : ['explorer', 'variants', 'service'],
        82  : ['impactanalysis', 'dashboard'],
        83  : ['impactanalysis', 'dashboard'],
        84  : ['impactanalysis', 'dashboard'],
        277 : ['abom', 'service']
    },

    apps : {
        explorer       : { label : 'Product Data Explorer' , hint : 'Stückliste mit Kennzahlen' },
        impactanalysis : { label : 'Change Impact Analysis', hint : 'Was ist von einer Änderung betroffen?' },
        compare        : { label : 'BOM Comparison'        , hint : 'Zwei Stände nebeneinander' },
        mbom           : { label : 'MBOM Editor'           , hint : 'Fertigungsstückliste' },
        classes        : { label : 'Classification Browser', hint : 'Über Klassen und Merkmale finden' },
        portal         : { label : 'PLM Portal'            , hint : 'Details, Stückliste, Dateien' },
        variants       : { label : 'Variants Manager'      , hint : 'Varianten des Produkts' },
        service        : { label : 'Service Portal'        , hint : 'Ersatzteile finden' },
        dashboard      : { label : 'Dashboard'             , hint : 'Arbeitsvorrat und Workflow' },
        abom           : { label : 'Asset BOM Editor'      , hint : 'Stückliste der Anlage' }
    },

    // Verknüpfungs-Panels: erscheinen nur, wenn der Workspace den Tab hat
    linked : [
        { tab : 'WORKFLOW_REFERENCES', panel : 'insertChangeProcesses', id : 'processes'    , label : 'Change-Prozesse' },
        { tab : 'LINKEDITEMS'        , panel : 'insertManagedItems'   , id : 'managed'      , label : 'Betroffene Items' },
        { tab : 'BOM_WHERE_USED'     , panel : 'insertParents'        , id : 'parents'      , label : 'Verwendet in' },
        { tab : 'RELATIONSHIPS'      , panel : 'insertRelationships'  , id : 'relationships', label : 'Beziehungen' },
        { tab : 'SOURCING'           , panel : 'insertSourcing'       , id : 'sourcing'     , label : 'Lieferanten' },
        { tab : 'PROJECT_MANAGEMENT' , panel : 'insertProject'        , id : 'project'      , label : 'Projekt' }
    ],

    // Datenqualitäts-Regeln (lib/agent-tools.js)
    quality : {
        openProcessDays : 30,
        maxBomItems     : 2000,
        fmFlatBomLimit  : null,     // gemessene FM-Obergrenze der flachen Stückliste, null = nicht bekannt
        unconfirmedFrom : 1000,     // ohne gemessene Grenze: ab hier "Vollständigkeit von FM nicht bestätigt"
        releasedStates  : ['Production', 'Released', 'Freigegeben'],
        workspaces : {
            57 : {
                numberField      : 'NUMBER',
                descriptionField : 'DESCRIPTION',
                makeBuyField     : 'MAKE_OR_BUY',
                buyValues        : ['Buy', 'Kaufteil', 'Purchase'],
                mpnField         : 'MANUFACTURER_PN',
                supplierField    : 'VENDOR',
                supplierSource   : 'SOURCING',     // Lieferant gilt auch als vorhanden, wenn der Sourcing-Tab Lieferanten hat
                classField       : 'CLASS_NAME',
                classification   : true,
                bomViewId        : 715,          // "Tree Navigator"
                revisionBias     : 'release'
            }
        }
    },

    // Assistent darf nur diese Felder vorschlagen (je Workspace-ID)
    agent : {
        editableFields : {
            57 : ['DESCRIPTION', 'BESCHREIBUNG_EN', 'MATERIAL', 'MANUFACTURER_PN', 'ITEM_WEIGHT']   // BENENNUNG_EN ist CREATE_ONLY
        }
    }

}
