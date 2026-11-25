# Mandant contelosuxdemo (erzeugt aus Fusion Manage, nicht von Hand ändern)

## Workspaces mit Rolle

| Rolle | ID | Name | Reiter | Workflow-Zustände (ungeordnet) |
|---|---|---|---|---|
| items | 57 | Items | Dateien, Stückliste, Verwendet in, Grid, Change-Prozesse, Betroffene Items, Beziehungen, Gelieferte Teile, Meilensteine, Projekt, Lieferanten | kein Workflow |
| documents | 71 | Documents | Grid, Dateien, Change-Prozesse | kein Workflow |
| changeTasks | 80 | Change Tasks | Dateien, Betroffene Items, Grid, Workflow, Meilensteine, Projekt, Beziehungen, Stückliste, Verwendet in, Lieferanten, Change-Prozesse, Gelieferte Teile | Completed, Assigned, On Hold, In Work, Review |
| problemReports | 82 | Problem Reports | Dateien, Betroffene Items, Beziehungen, Grid, Projekt, Workflow, Meilensteine | Change Request in progress, Create, Review, Technical Analysis, CAPA in progress, Completed, Closed |
| changeRequests | 83 | Change Requests | Dateien, Betroffene Items, Grid, Projekt, Workflow, Meilensteine, Beziehungen | Cancelled, Completed, Change Control Board Review, Perform Tasks, Review & Impact Analysis, Change Order in progress, Create, Rejected |
| changeOrders | 84 | Change Orders | Dateien, Betroffene Items, Grid, Projekt, Workflow, Beziehungen, Change-Prozesse | Preparation, Change Control Board Review, Cancelled, Released, Implemented, External Review, Perform Change, Results Review, Pushing to ERP, ERP Integration Issue, Submitted to ERP |
| projects | 86 | Projects | Dateien, Workflow, Grid, Projekt, Beziehungen | Project Approval, Planning, Concept, Development, Validation, Specification, Production, G1, G2, G3, G4, G5, Completed, Cancelled |
| projectTasks | 90 | Project Tasks | Dateien, Grid, Workflow, Meilensteine, Beziehungen | Completed, Assigned, Review, On Hold, In Work, Planning, Cancelled |
| products | 95 | Products | Dateien, Workflow, Meilensteine, Grid, Beziehungen | Proposal, Sales, Cancelled, Maintenance, Product Selection, Product Development, Product Launch, End of Life |
| nonConformances | 98 | Non Conformances | Dateien, Workflow | Identification In Progress, Under Review, Disposition In Progress, Closed, Cancelled, CAPA In Progress |
| requirements | 143 | Requirements | Stückliste, Verwendet in, Beziehungen, Dateien, Change-Prozesse, Grid | kein Workflow |
| supplierPackages | 147 | Supplier Packages | Dateien, Grid, Projekt, Workflow, Meilensteine, Beziehungen | Received, Cancelled, Shipped, Confirmed, Returned, Processing, Definition, IGI, Submitted, On Hold, Completed, Resolving Issues |
| sparePartsRequests | 208 | Spare Parts Request | Grid, Workflow, Dateien | Completed, Returned, Requested, In Work |
| itemVariants | 241 | Item Variants | Change-Prozesse, Stückliste, Grid, Verwendet in, Lieferanten, Gelieferte Teile, Beziehungen, Betroffene Items, Dateien, Meilensteine, Projekt | kein Workflow |
| designReviews | 307 | Design Reviews | Betroffene Items, Dateien, Workflow, Grid, Projekt, Meilensteine | In Progress, Completed, Rework, Planning, Signing, Preparation |
| designReviewTasks | 308 | Design Review Tasks | Dateien, Grid, Change-Prozesse, Workflow, Stückliste, Verwendet in, Lieferanten, Gelieferte Teile, Betroffene Items, Meilensteine, Beziehungen, Projekt | Complete, Assigned, Review, On Hold, In Work |
| engineeringProjectActivities | 571 | Engineering Project Activities | Workflow, Beziehungen, Dateien, Grid, Projekt | Completed, Review, Requested, On Hold, Planning, In Work |
| engineeringProjects | 573 | Engineering Projects | Dateien, Projekt, Workflow, Beziehungen | Completed, Capture Lessons Learned, Approval, Planning, In Work |
| konfiguratix | 637 | Konfiguratix | Change-Prozesse, Workflow, Stückliste, Verwendet in, Lieferanten, Gelieferte Teile, Beziehungen, Betroffene Items, Dateien, Grid, Meilensteine, Projekt |  |
| visiTest | 736 | VisiTEST | Change-Prozesse, Workflow, Stückliste, Verwendet in, Lieferanten, Gelieferte Teile, Beziehungen, Betroffene Items, Dateien, Grid, Meilensteine, Projekt | Order Review, Complete, Quote sent, KickOFF Meeting |
| visiTestMeeting | 737 | VisiTEST_Meeting | Change-Prozesse, Workflow, Stückliste, Verwendet in, Lieferanten, Gelieferte Teile, Beziehungen, Betroffene Items, Dateien, Grid, Meilensteine, Projekt | Complete, Create |
| serialNumbers | 901 | Serial Numbers | Grid, Dateien, Change-Prozesse, Stückliste, Verwendet in, Lieferanten, Gelieferte Teile, Beziehungen, Betroffene Items, Meilensteine, Projekt | kein Workflow |
| assetGroups | 902 | Asset Groups | Dateien, Betroffene Items, Grid, Projekt, Workflow | In Work, Completed, Planning, TEMPLATE, Archived |
| orderProjectDeliveries | 903 | Order Project Deliveries | Dateien, Betroffene Items, Projekt, Workflow | Completed, Arrived, In Process, TEMPLATE, Archived, On Hold, Shipped, Planning |
| assets | 904 | Assets | Dateien, Grid, Workflow, Projekt, Beziehungen | Creation, Quote Creation, Quote Sent, Archived, FAT, Concept, Assembly, Production, Shipment, Prepare Shipment, In Service, Delivered, Decommissioned, Installation, In Operation, SAT, Onsite Rework, Prepare Decommissioning, Engineering, TEMPLATE, In Transition, Retrofit Completed, Retrofit Preparation |
| orderProjectTasks | 905 | Order Project Tasks | Grid, Dateien, Beziehungen, Workflow | Completed, Review, Requested, On Hold, Planned, In Work |
| assetItems | 906 | Asset Items | Grid, Dateien, Stückliste, Verwendet in, Change-Prozesse, Beziehungen | kein Workflow |
| assetServices | 907 | Asset Services | Dateien, Grid, Betroffene Items, Workflow, Meilensteine, Projekt | Completed, Assigned, Definition, In Progress, Confirmed, On Hold, Cancelled |
| orderProjects | 908 | Order Projects | Dateien, Betroffene Items, Grid, Projekt, Workflow | FAT in progress, Design & Assembly, Not All Assets Operational, All Assets Operational, Project Initiation, Quote Submitted, TEMPLATE, SAT in progress, Archived, Decommissioned, Delivery in progress |
| viesFreigabe | 934 | VIES Freigabe | Betroffene Items, Dateien, Workflow |  |
| service | 1000 | Service | Grid, Dateien, Change-Prozesse, Stückliste, Verwendet in, Lieferanten, Gelieferte Teile, Beziehungen, Betroffene Items, Meilensteine, Projekt | kein Workflow |

## Pflichtfelder beim Anlegen

- Change Tasks (80): PRIORITY „“
- Change Requests (83): TITLE „“
- Change Orders (84): DESCRIPTION „“, TITLE „“
- Projects (86): START_DATE „“, TITLE „“
- Project Tasks (90): TITLE „“
- Products (95): TITLE „“
- Non Conformances (98): SEVERITY „“
- Requirements (143): TITLE „“
- Design Reviews (307): TITLE „“, TYPE „“
- Design Review Tasks (308): TITLE „“
- Engineering Project Activities (571): TITLE „“
- Engineering Projects (573): KICKOFF_PLANNED_COMPLETION „“, TITLE „“
- Asset Groups (902): TITLE „“
- Order Project Deliveries (903): TITLE „“
- Assets (904): TITLE „“
- Asset Services (907): URGENCY „“
- Order Projects (908): TITLE „“
- VIES Freigabe (934): TITLE „“

## Felder der Datenqualitäts-Regeln

- Items (57): classField = CLASS_NAME „Class Name“, descriptionField = DESCRIPTION „Description“, makeBuyField = MAKE_OR_BUY „Make or Buy“, mpnField = MANUFACTURER_PN „Manufacturer P/N“, numberField = NUMBER „Number“, supplierField = VENDOR „Vendor“
