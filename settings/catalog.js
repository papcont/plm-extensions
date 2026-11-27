// Katalog der Plattform: Apps, Module, Item-Kontext und API-Endpunkt-Zuordnung.
// Plan docs/platform/PLAN-platform.md §6. Erzeugt am 2026-11-25 aus den Routen und den Aufrufern im
// Browser-Code (ein Endpunkt ist 'core', wenn eine Kern-App oder das Framework ihn nutzt, sonst gehört er zu den Modulen
// der Apps, die ihn aufrufen). test/platform/catalog.test.js prüft, dass jede Route und jeder Endpunkt hier steht.
// Änderungen von Hand sind erlaubt; neue Routen/Endpunkte müssen hier ergänzt werden.

module.exports = {
    modules : [
        "core",
        "bom",
        "change-quality",
        "service",
        "iot",
        "supplier",
        "product",
        "integration",
        "admin",
        "feige-variants",
        "visiconsult-mep",
        "assistant"
    ],
    // Kundenmodule: feige-variants = Variant BOM Editor + /applus (APplus-Abgleich, in app.js an das Modul gebunden);
    // visiconsult-mep = M/E Alignment und M/E & Process BOM Editor (Settings-Schlüssel mep, Kontext Equipments bzw. Assets)
    customerModules : [
        "feige-variants",
        "visiconsult-mep"
    ],
    apps : [
        { id : "start", route : "/start", view : "start", module : "core", title : "PLM UX Extensions", license : "basic", status : "ready" },
        { id : "landing", route : "/landing", view : "landing", module : "core", title : "PLM TS User Experiences", license : "basic", status : "ready" },
        { id : "troubleshooting", route : "/troubleshooting", view : "troubleshooting", module : "core", title : "PLM UX Troubleshooting Guide", license : "basic", status : "ready" },
        { id : "chrome-extension", route : "/chrome-extension", view : "chrome-extension", module : "integration", title : "PLM UX Chrome Extension", license : "standard", status : "ready" },
        { id : "docs", route : "/docs", view : "docs", module : "dev", title : "PLM UX Developer Guide", license : "standard", status : "dev" },        {
            id : "abom",
            route : "/abom",
            view : "apps/abom",
            module : "service",
            title : "Asset BOM Editor",
            license : "basic",
            status : "ready",
            context : {
                accepts : "item",
                roles : [
                    "assets"
                ]
            }
        },
        {
            id : "classes",
            route : "/classes",
            view : "apps/classes",
            module : "core",
            title : "Classification Browser",
            license : "basic",
            status : "ready",
            context : {
                accepts : "item",
                roles : [
                    "items"
                ]
            }
        },
        {
            id : "client",
            route : "/client",
            view : "apps/client",
            module : "core",
            title : "Mobile PLM Client",
            license : "basic",
            status : "ready"
        },
        {
            id : "compare",
            route : "/compare",
            view : "apps/compare",
            module : "bom",
            title : "BOM Comparison",
            license : "standard",
            status : "ready",
            context : { assembly : true,
                accepts : "item",
                tabs : [ "BOM_LIST" ],
                roles : [
                    "items",
                    "products"
                ]
            }
        },
        {
            id : "intelligent-sourcing",
            route : "/intelligent-sourcing",
            view : "apps/intelligent-sourcing",
            module : "supplier",
            title : "Intelligent Sourcing",
            license : "standard",
            status : "ready"
        },
        {
            id : "dashboard",
            route : "/dashboard",
            view : "apps/dashboard",
            module : "core",
            title : "Dashboard",
            license : "basic",
            status : "ready",
            context : {
                accepts : "item",
                tabs : [ "WORKFLOW_ACTIONS" ],
                roles : [
                    "problemReports",
                    "changeRequests",
                    "changeOrders"
                ]
            }
        },
        {
            id : "bom-export-attachment-studio",
            route : "/bom-export-attachment-studio",
            view : "apps/bom-export-attachment-studio",
            module : "bom",
            title : "BOM Export And Attachment Studio",
            license : "standard",
            status : "ready"
        },
        {
            id : "supplier-package-center",
            route : "/supplier-package-center",
            view : "apps/supplier-package-center",
            module : "supplier",
            title : "Supplier Package Center",
            license : "standard",
            status : "ready"
        },
        {
            id : "design-review-closure",
            route : "/design-review-closure",
            view : "apps/design-review-closure",
            module : "change-quality",
            title : "Design Review Closure Cockpit",
            license : "contributor",
            status : "ready"
        },
        {
            id : "dpp-readiness",
            route : "/dpp-readiness",
            view : "apps/dpp-readiness",
            module : "product",
            title : "Digital Product Passport Readiness",
            license : "contributor",
            status : "ready"
        },
        {
            id : "editor",
            route : "/editor",
            view : "apps/editor",
            module : "bom",
            title : "Specification Editor",
            license : "standard",
            status : "ready",
            context : {
                accepts : "item",
                roles : []
            }
        },
        {
            id : "erp",
            route : "/erp",
            view : "apps/erp",
            module : "integration",
            title : "ERP Integration",
            license : "standard",
            status : "ready"
        },
        {
            id : "explorer",
            route : "/explorer",
            view : "apps/explorer",
            module : "core",
            title : "Product Data Explorer",
            license : "basic",
            status : "ready",
            context : { assembly : true,
                accepts : "item",
                tabs : [ "BOM_LIST" ],
                roles : [
                    "items",
                    "products"
                ]
            }
        },
        {
            id : "impactanalysis",
            route : "/impactanalysis",
            view : "apps/impactanalysis",
            module : "change-quality",
            title : "Change Impact Analysis",
            license : "contributor",
            status : "ready",
            context : {
                accepts : "item",
                roles : [
                    "items",
                    "changeOrders",
                    "changeRequests",
                    "problemReports"
                ]
            }
        },
        {
            id : "installed-base-service",
            route : "/installed-base-service",
            view : "apps/installed-base-service",
            module : "service",
            title : "Installed Base Service Cockpit",
            license : "basic",
            status : "ready"
        },
        {
            id : "instances",
            route : "/instances",
            view : "apps/instances",
            module : "bom",
            title : "BOM Instances Editor",
            license : "standard",
            status : "ready",
            context : {
                accepts : "item",
                roles : ["assets"]
            }
        },
        {
            id : "mbom",
            route : "/mbom",
            view : "apps/mbom",
            module : "bom",
            title : "Manufacturing BOM Editor",
            license : "standard",
            status : "ready",
            context : { assembly : true,
                accepts : "item",
                tabs : [ "BOM_LIST" ],
                roles : [
                    "items"
                ]
            }
        },
        {
            id : "navigator",
            route : "/navigator",
            view : "apps/navigator",
            module : "core",
            title : "Workspace Navigator",
            license : "basic",
            status : "ready"
        },
        {
            id : "home",
            route : "/home",
            view : "apps/home",
            module : "core",
            title : "Startseite",
            license : "basic",
            status : "pilot"
        },
        {
            id : "portal",
            route : "/portal",
            view : "apps/portal",
            module : "core",
            title : "PLM Portal",
            license : "basic",
            status : "ready",
            coveredByHome : true,   // Suche, Stückliste, Viewer, Details, Dateien zeigt die Startseite; nur noch per Adresse (26.11.2026)
            context : {
                accepts : "item",
                roles : [
                    "items",
                    "products"
                ]
            }
        },
        {
            id : "portfolio",
            route : "/portfolio",
            view : "apps/portfolio",
            module : "product",
            title : "Product Portfolio Catalog",
            license : "contributor",
            status : "ready"
        },
        {
            id : "product-traceability",
            route : "/product-traceability",
            view : "apps/product-traceability",
            module : "product",
            title : "Product Data Traceability Hub",
            license : "contributor",
            status : "ready"
        },
        {
            id : "quality-closure",
            route : "/quality-closure",
            view : "apps/quality-closure",
            module : "change-quality",
            title : "Quality Closure Cockpit",
            license : "contributor",
            status : "ready"
        },
        {
            id : "launch-readiness",
            route : "/launch-readiness",
            view : "apps/launch-readiness",
            module : "product",
            title : "NPI Launch Readiness Board",
            license : "contributor",
            status : "ready"
        },
        {
            id : "projects",
            route : "/projects",
            view : "apps/projects",
            module : "product",
            title : "Projects Dashboard",
            license : "contributor",
            status : "ready"
        },
        {
            id : "reports",
            route : "/reports",
            view : "apps/reports",
            module : "core",
            title : "Reports Dashboard",
            license : "basic",
            status : "ready"
        },
        {
            id : "requirements-coverage",
            route : "/requirements-coverage",
            view : "apps/requirements-coverage",
            module : "change-quality",
            title : "Requirements Coverage Matrix",
            license : "contributor",
            status : "ready"
        },
        {
            id : "release-readiness",
            route : "/release-readiness",
            view : "apps/release-readiness",
            module : "change-quality",
            title : "Product Release Readiness Cockpit",
            license : "contributor",
            status : "ready"
        },
        {
            id : "reviews",
            route : "/reviews",
            view : "apps/reviews",
            module : "change-quality",
            title : "Design Reviews",
            license : "contributor",
            status : "ready"
        },
        {
            id : "sbom",
            route : "/sbom",
            view : "apps/sbom",
            module : "bom",
            title : "Service BOM Editor",
            license : "standard",
            status : "ready",
            context : {
                accepts : "item",
                tabs : [ "BOM_LIST" ],
                roles : [
                    "products",
                    "assets"
                ]
            }
        },
        {
            id : "service",
            route : "/service",
            view : "apps/service",
            module : "service",
            title : "Services Portal",
            license : "basic",
            status : "ready",
            context : { assembly : true,
                accepts : "item",
                roles : ["items", 
                    "products",
                    "assets"
                ]
            }
        },
        {
            id : "spare-parts-desk",
            route : "/spare-parts-desk",
            view : "apps/spare-parts-desk",
            module : "service",
            title : "Spare Parts Request Desk",
            license : "basic",
            status : "ready"
        },
        {
            id : "supplier-center",
            route : "/supplier-center",
            view : "apps/supplier-center",
            module : "supplier",
            title : "Supplier Command Center",
            license : "standard",
            status : "ready"
        },
        {
            id : "test-validation-hub",
            route : "/test-validation-hub",
            view : "apps/test-validation-hub",
            module : "change-quality",
            title : "Test And Validation Evidence Hub",
            license : "contributor",
            status : "ready"
        },
        {
            id : "variant-governance",
            route : "/variant-governance",
            view : "apps/variant-governance",
            module : "bom",
            title : "Variant Governance Cockpit",
            license : "standard",
            status : "ready"
        },
        {
            id : "variants",
            route : "/variants",
            view : "apps/variants",
            module : "bom",
            title : "Variants Manager",
            license : "standard",
            status : "ready",
            context : {
                accepts : "item",
                roles : [
                    "products",
                    "items"
                ]
            }
        },
        {
            id : "variants-bom",
            route : "/variants-bom",
            view : "apps/variants-bom",
            module : "feige-variants",
            title : "Variant BOM Editor",
            license : "standard",
            status : "ready"
        },
        {
            id : "mealign",
            route : "/mealign",
            view : "dev/mealign",
            module : "visiconsult-mep",
            title : "M/E Alignment",
            license : "standard",
            status : "pilot",
            context : {
                accepts : "item",
                roles : [
                    "equipments",
                    "assets"
                ]
            }
        },
        {
            id : "mepbom",
            route : "/mepbom",
            view : "dev/mepbom",
            module : "visiconsult-mep",
            title : "M/E & Process BOM Editor",
            license : "standard",
            status : "pilot",
            context : {
                accepts : "item",
                roles : [
                    "equipments",
                    "assets"
                ]
            }
        },
        {
            id : "data",
            route : "/data",
            view : "admin/data",
            module : "admin",
            title : "Data Manager",
            license : "standard",
            status : "ready"
        },
        {
            id : "insights",
            route : "/insights",
            view : "admin/insights",
            module : "admin",
            title : "Tenant Insights Dashboard",
            license : "standard",
            status : "ready"
        },
        {
            id : "outstanding-work",
            route : "/outstanding-work",
            view : "admin/outstanding-work",
            module : "admin",
            title : "Outstanding Work Report",
            license : "standard",
            status : "ready"
        },
        {
            id : "shortcuts",
            route : "/shortcuts",
            view : "admin/shortcuts",
            module : "admin",
            title : "Admin Shortcuts Panel",
            license : "standard",
            status : "ready"
        },
        {
            id : "users",
            route : "/users",
            view : "admin/users",
            module : "admin",
            title : "User Settings Manager",
            license : "standard",
            status : "ready"
        },
        {
            id : "comparison",
            route : "/comparison",
            view : "admin/comparison",
            module : "admin",
            title : "Tenant Comparison",
            license : "standard",
            status : "ready"
        },
        {
            id : "workspace-health",
            route : "/workspace-health",
            view : "admin/workspace-health",
            module : "admin",
            title : "Workspace Health Scanner",
            license : "standard",
            status : "ready"
        },
        {
            id : "addins-similar",
            route : "/addins/similar",
            view : "addins/similar",
            module : "integration",
            title : "Similar Items",
            license : "standard",
            status : "ready"
        },
        {
            id : "addins-item-classification",
            route : "/addins/item-classification",
            view : "addins/item-classification",
            module : "integration",
            title : "Item Classification",
            license : "standard",
            status : "ready"
        },
        {
            id : "addins-context",
            route : "/addins/context",
            view : "addins/context",
            module : "core",
            title : "Context Browser",
            license : "basic",
            status : "ready"
        },
        {
            id : "addins-item",
            route : "/addins/item",
            view : "addins/item",
            module : "core",
            title : "Item Master",
            license : "basic",
            status : "ready"
        },
        {
            id : "addins-login",
            route : "/addins/login",
            view : "addins/login",
            module : "core",
            title : "Autodesk Login",
            license : "basic",
            status : "ready"
        },
        {
            id : "addins-pdm-search",
            route : "/addins/pdm-search",
            view : "addins/pdm-search",
            module : "core",
            title : "PDM Search",
            license : "basic",
            status : "ready"
        },
        {
            id : "addins-projects",
            route : "/addins/projects",
            view : "addins/projects",
            module : "integration",
            title : "PLM Projects",
            license : "standard",
            status : "ready"
        },
        {
            id : "addins-tasks",
            route : "/addins/tasks",
            view : "addins/tasks",
            module : "integration",
            title : "My Tasks",
            license : "standard",
            status : "ready"
        },
        {
            id : "gallery",
            route : "/gallery",
            view : "framework/gallery",
            module : "dev",
            title : "UX Components Gallery",
            license : "standard",
            status : "dev"
        },
        {
            id : "studio",
            route : "/studio",
            view : "framework/studio",
            module : "dev",
            title : "Panel Configuration Studio",
            license : "standard",
            status : "dev"
        },
        {
            id : "template",
            route : "/template",
            view : "tutorial/1-template",
            module : "dev",
            title : "App Template Page",
            license : "standard",
            status : "dev"
        },
        {
            id : "playground",
            route : "/playground",
            view : "custom/playground",
            module : "dev",
            title : "UX Playground",
            license : "standard",
            status : "dev"
        },
        {
            id : "assets",
            route : "/assets",
            view : "dev/assets",
            module : "dev",
            title : "Asset Management",
            license : "standard",
            status : "dev"
        },
        {
            id : "browser",
            route : "/browser",
            view : "dev/browser",
            module : "dev",
            title : "PLM Browser",
            license : "standard",
            status : "dev"
        },
        {
            id : "change",
            route : "/change",
            view : "dev/change",
            module : "dev",
            title : "Change Manager",
            license : "standard",
            status : "dev"
        },
        {
            id : "configurator",
            route : "/configurator",
            view : "dev/configurator",
            module : "dev",
            title : "Product Configuration Editor",
            license : "standard",
            status : "dev"
        },
        {
            id : "control",
            route : "/control",
            view : "dev/control",
            module : "dev",
            title : "Remote Device Control",
            license : "standard",
            status : "dev"
        },
        {
            id : "customer",
            route : "/customer",
            view : "dev/customer",
            module : "dev",
            title : "Customer Services",
            license : "standard",
            status : "dev"
        },
        {
            id : "matrix",
            route : "/matrix",
            view : "dev/matrix",
            module : "dev",
            title : "Matrix",
            license : "standard",
            status : "dev"
        },
        {
            id : "mbom-upgrade",
            route : "/mbom-upgrade",
            view : "dev/mbom-upgrade",
            module : "dev",
            title : "MBOM Upgrade Editor",
            license : "standard",
            status : "dev"
        },
        {
            id : "mebom",
            route : "/mebom",
            view : "dev/mebom",
            module : "dev",
            title : "Mechatronic BOM Editor",
            license : "standard",
            status : "dev"
        },
        {
            id : "pbom",
            route : "/pbom",
            view : "dev/pbom",
            module : "dev",
            title : "Manufacturing Process Editor",
            license : "standard",
            status : "dev"
        },
        {
            id : "pdm",
            route : "/pdm",
            view : "dev/pdm",
            module : "dev",
            title : "Vault Browser",
            license : "standard",
            status : "dev"
        },
        {
            id : "pdm-explorer",
            route : "/pdm-explorer",
            view : "dev/pdm-explorer",
            module : "dev",
            title : "PDM Explorer",
            license : "standard",
            status : "dev"
        },
        {
            id : "pnd",
            route : "/pnd",
            view : "dev/pnd",
            module : "dev",
            title : "Product Data & Processes Explorer",
            license : "standard",
            status : "dev"
        },
        {
            id : "resources",
            route : "/resources",
            view : "dev/resources",
            module : "dev",
            title : "Resource Allocation",
            license : "standard",
            status : "dev"
        },
        {
            id : "transmittals",
            route : "/transmittals",
            view : "dev/transmittals",
            module : "dev",
            title : "Transmittals Client",
            license : "standard",
            status : "dev"
        },
        {
            id : "worklist",
            route : "/worklist",
            view : "dev/worklist",
            module : "dev",
            title : "Worklist",
            license : "standard",
            status : "dev"
        },
        {
            id : "forma-issues",
            route : "/forma-issues",
            view : "apps/forma-issues",
            module : "change-quality",
            title : "Forma Issues",
            license : "standard",
            status : "pilot"
        },
        {
            id : "condition-monitoring",
            route : "/condition-monitoring",
            view : "apps/condition-monitoring",
            module : "iot",
            title : "Condition Monitoring",
            license : "basic",
            status : "pilot"
        }
    ],
    api : {
        // /services (REV-PLAT-005): erstes Pfadsegment -> Modul; 'dev' nur im Entwicklungsmodus
        services : {
            "/storage" : "core",
            "/chrome" : [ "integration" ],
            "/chrome-installer" : [ "integration" ],
            "/get-printer-status" : [ "dev" ],
            "/submit-print-job" : [ "dev" ],
            "/resupply" : [ "dev" ]
        },
        plm : {
            "/clear-cache": [
                "admin"
            ],
            "/tabs": "core",
            "/sections": "core",
            "/fields": "core",
            "/picklists": [
                "admin"
            ],
            "/picklist-setup": [
                "admin",
                "feige-variants"
            ],
            "/picklist": "core",
            "/filtered-picklist": "core",
            "/related-workspaces": "core",
            "/linked-workspaces": "core",
            "/create": "core",
            "/edit": "core",
            "/clone": "core",
            "/archive": "core",
            "/unarchive": "core",
            "/is-archived": [
                "change-quality"
            ],
            "/descriptor": "core",
            "/is-component": "core",
            "/change-summary": "core",
            "/set-owner": [
                "admin"
            ],
            "/add-owner": [
                "admin"
            ],
            "/remove-owner": [
                "admin"
            ],
            "/clear-owners": [
                "admin"
            ],
            "/details": "core",
            "/derived": "core",
            "/image": "core",
            "/image-cache": "core",
            "/upload-image": "core",
            "/upload-file": "core",
            "/grid": "core",
            "/add-grid-row": "core",
            "/update-grid-row": "core",
            "/remove-grid-row": "core",
            "/grid-columns": "core",
            "/sources": "core",
            "/quote": "core",
            "/quotes": "core",
            "/relationships": "core",
            "/add-relationship": [
                "bom",
                "change-quality"
            ],
            "/update-relationship": [
                "change-quality"
            ],
            "/remove-relationship": [
                "change-quality"
            ],
            "/manages": "core",
            "/managed-item": [
                "change-quality"
            ],
            "/managed-fields": "core",
            "/add-managed-items": "core",
            "/update-managed-item": [
                "change-quality"
            ],
            "/remove-managed-item": "core",
            "/changes": "core",
            "/attachments": "core",
            "/zip-export": [
                "bom",
                "supplier"
            ],
            "/related-attachments": "core",
            "/download": "core",
            "/export-attachments": "core",
            "/upload/:wsId/:dmsId": "core",
            "/upload-file": "core",
            "/upload-screenshot": "core",
            "/import-attachment": [
                "admin"
            ],
            "/delete-attachments": [
                "admin"
            ],
            "/list-viewables": [
                "change-quality"
            ],
            "/get-viewable": "core",
            "/get-viewables": "core",
            "/bom-views": "core",
            "/bom-views-and-fields": "core",
            "/bom-view-fields": [
                "change-quality"
            ],
            "/bom-view-by-name": [
                "service"
            ],
            "/bom": "core",
            "/bom-flat": "core",
            "/bom-item": [
                "bom"
            ],
            "/bom-edge": "core",
            "/bom-add": ["bom","service"],
            "/bom-update": [
                "bom"
            ],
            "/bom-remove": ["bom","service"],
            "/where-used": "core",
            "/parents": "core",
            "/related-items": "core",
            "/project": "core",
            "/add-project-item": "core",
            "/remove-project-item": "core",
            "/logs": "core",
            "/versions": "core",
            "/transitions": "core",
            "/transition": "core",
            "/workflow-history": "core",
            "/lifecycle-transition": [
                "admin"
            ],
            "/mow": "core",
            "/bookmarks": "core",
            "/add-bookmark": "core",
            "/remove-bookmark": "core",
            "/recent": "core",
            "/items": "core",
            "/search": "core",
            "/find-match": "core",
            "/search-descriptor": "core",
            "/search-bulk": [
                "product"
            ],
            "/search-class": "core",
            "/classes": "core",
            "/classes-tree": "core",
            "/class-fields": "core",
            "/class-properties": "core",
            "/tableaus": "core",
            "/tableau-init": "core",
            "/tableau-add": "core",
            "/tableau-clone": [
                "admin"
            ],
            "/tableau-update": "core",
            "/tableau-delete": [
                "admin"
            ],
            "/tableau-columns": "core",
            "/tableau-data": "core",
            "/reports": "core",
            "/report": "core",
            "/charts-available": [
                "admin"
            ],
            "/chart-set": [
                "admin"
            ],
            "/charts-pinned": [
                "admin"
            ],
            "/login-admin": ["admin"],
            "/workspace": "core",
            "/workspaces": "core",
            "/workspace-counter": [
                "admin",
                "bom",
                "change-quality",
                "product",
                "service",
                "supplier"
            ],
            "/get-workspace-id": "core",
            "/workspace-scripts": [
                "admin"
            ],
            "/workspace-relationships": "core",
            "/workspace-all-relationships": [
                "admin"
            ],
            "/workspace-print-views": [
                "admin"
            ],
            "/workspace-workflow-states": [
                "admin"
            ],
            "/workspace-workflow-transitions": "core",
            "/workspace-lifecycle-transitions": [
                "admin"
            ],
            "/scripts": [
                "admin"
            ],
            "/script": [
                "admin"
            ],
            "/run-item-script": [
                "admin"
            ],
            "/roles": [
                "admin"
            ],
            "/groups": [
                "admin"
            ],
            "/users": ["admin"],
            "/add-user": [
                "admin"
            ],
            "/assign-groups": [
                "admin"
            ],
            "/unassign-group": [
                "admin"
            ],
            "/groups-assigned": "core",
            "/me": "core",
            "/preference": [
                "admin"
            ],
            "/permissions-definition": [
                "admin"
            ],
            "/permissions": "core",
            "/system-logs": [
                "admin"
            ],
            "/excel-export": [
                "admin",
                "bom",
                "supplier"
            ]
        },
        aps : {
            "/hubs": "core",
            "/projects": "core",
            "/top-folders": "core",
            "/folder": "core",
            "/item-versions": "core",
            "/upload": "core",
            "/add-xref": "core",
            "/properties": "core",
            "/model": "core",
            "/component": "core",
            "/component-bom": "core",
            "/bom": "core"
        }
    }
};
