export type Language = 'sr' | 'en';

export interface Translation {
  navShopping: string;
  navTasks: string;
  navSpending: string;
  navSettings: string;
  brand: string;
  heroTitle: string;
  heroSubtitle: string;
  listCountSuffix: string;
  addLabel: string;
  itemPlaceholder: string;
  addButton: string;
  activeTitle: string;
  boughtTitle: string;
  emptyTitle: string;
  emptySubtitle: string;
  noActiveTitle: string;
  noActiveSubtitle: string;
  syncChecking: string;
  syncDisconnected: string;
  syncInProgress: string;
  syncCompleted: string;
  syncFailed: string;
  syncNow: string;
  syncConnect: string;
  loadError: string;
  saveError: string;
  retry: string;
  removeItem: string;
  settingsTitle: string;
  languageTitle: string;
  languageSubtitle: string;
  languageSerbian: string;
  languageEnglish: string;
  driveTitle: string;
  driveStatus: string;
  driveDescription: string;
  driveCreateTitle: string;
  driveCreateDescription: string;
  driveCreateButton: string;
  driveJoinTitle: string;
  driveJoinDescription: string;
  drivePickFileDescription: string;
  drivePickFileButton: string;
  driveFilePlaceholder: string;
  driveJoinButton: string;
  drivePartnerEmailPlaceholder: string;
  driveShareButton: string;
  driveDisconnectButton: string;
  driveConnectedAccount: string;
  driveConnectionDescription: string;
  driveCreatedMessage: string;
  driveJoinedMessage: string;
  driveSharedMessage: string;
  driveDisconnectedMessage: string;
  driveActionError: string;
  driveLoadError: string;
  localTitle: string;
  localDescription: string;
  preferenceError: string;
  updatesTitle: string;
  updatesSubtitle: string;
  updatesVersionLabel: string;
  updatesChannelLabel: string;
  updatesSourceLabel: string;
  updatesSourceEmbedded: string;
  updatesSourceOta: string;
  updatesCheckButton: string;
  updatesRestartButton: string;
  updatesUpToDate: string;
  updatesReadyMessage: string;
  updatesCheckError: string;
  updatesDisabledNote: string;
  boughtToday: string;
  boughtYesterday: string;
  notificationsTitle: string;
  notificationsSubtitle: string;
  notificationsEnabled: string;
  notificationsDisabled: string;
  notificationsDenied: string;
  notificationsUnsupported: string;
  notificationsEnableButton: string;
  notificationsOpenSettingsButton: string;
  notificationsError: string;
  notificationsTaskSyncNote: string;
  notificationsExactSectionTitle: string;
  notificationsExactSectionSubtitle: string;
  notificationsExactAlarmsTitle: string;
  notificationsExactAlarmsGranted: string;
  notificationsExactAlarmsDenied: string;
  notificationsExactAlarmsGuide: string;
  notificationsExactAlarmsButton: string;
  notificationsBatteryTitle: string;
  notificationsBatteryUnrestricted: string;
  notificationsBatteryRestricted: string;
  notificationsBatteryUnknown: string;
  notificationsBatteryGuide: string;
  notificationsBatteryButton: string;
  notificationsBatteryOemHint: string;
  notificationsOpenAppInfoButton: string;
  tasksExactBannerTitle: string;
  tasksExactBannerBoth: string;
  tasksExactBannerAlarmOnly: string;
  tasksExactBannerBatteryOnly: string;
  tasksExactBannerGuideButton: string;
  tasksHeroTitle: string;
  tasksHeroSubtitle: string;
  tasksNewButton: string;
  tasksUpcomingTitle: string;
  tasksCompletedTitle: string;
  tasksCountSuffix: string;
  tasksEmptyTitle: string;
  tasksEmptySubtitle: string;
  tasksNoUpcomingTitle: string;
  tasksNoUpcomingSubtitle: string;
  tasksLoadError: string;
  tasksSaveError: string;
  tasksSyncDisconnected: string;
  tasksSyncCompleted: string;
  tasksSyncFailed: string;
  tasksSyncBeforeNotifyNote: string;
  tasksPermissionBannerTitle: string;
  tasksPermissionBannerSubtitle: string;
  tasksDateToday: string;
  tasksDateTomorrow: string;
  tasksDateYesterday: string;
  tasksOverdueLabel: string;
  tasksReminderPrefix: string;
  tasksRemoveAccessibility: string;
  tasksAdvancedMessage: string;
  tasksUndoButton: string;
  taskEditorNewTitle: string;
  taskEditorEditTitle: string;
  taskTitleLabel: string;
  taskTitlePlaceholder: string;
  taskTitleRequiredError: string;
  taskNotesLabel: string;
  taskNotesPlaceholder: string;
  taskDueDateLabel: string;
  taskDueTimeLabel: string;
  taskDueTodayPreset: string;
  taskDueTomorrowPreset: string;
  taskDueClearButton: string;
  taskPickDateButton: string;
  taskPickTimeButton: string;
  taskReminderLabel: string;
  taskReminderOffPreset: string;
  taskReminderAtDuePreset: string;
  taskReminderHourBeforePreset: string;
  taskReminderTomorrowMorningPreset: string;
  taskReminderCustomButton: string;
  taskReminderSyncNote: string;
  taskRecurrenceLabel: string;
  taskRecurrenceOneTime: string;
  taskRecurrenceDaily: string;
  taskRecurrenceWeekly: string;
  taskRecurrenceMonthly: string;
  taskRecurrenceEveryThreeMonths: string;
  taskRecurrenceCustom: string;
  taskRecurrenceEveryPrefix: string;
  taskRecurrenceDaysUnit: string;
  taskRecurrenceWeeksUnit: string;
  taskRecurrenceMonthsUnit: string;
  taskRecurrenceDueNote: string;
  taskSaveButton: string;
  taskCancelButton: string;
  taskDeleteButton: string;
  taskDeleteConfirmTitle: string;
  taskDeleteConfirmBody: string;
  taskDeleteConfirmButton: string;
  taskDoneButton: string;
  taskAddDateTime: string;
  taskScheduleSheetTitle: string;
  taskAlertSheetTitle: string;
  taskSetTimeLabel: string;
  taskRepeatNoneLabel: string;
  taskAlertLabel: string;
  taskAlertAtDue: string;
  taskAlert15MinBefore: string;
  taskAlert1HourBefore: string;
  taskAlertDayBefore9Am: string;
  taskAlert1DayBefore: string;
  taskAlertCustom: string;
  taskAlertNone: string;
  taskClearAccessibility: string;
  taskPrevMonthAccessibility: string;
  taskNextMonthAccessibility: string;
  spendingHeroTitle: string;
  spendingHeroSubtitle: string;
  spendingScanReceiptButton: string;
  spendingAddButton: string;
  spendingMonthTotalLabel: string;
  spendingBudgetRemainingLabel: string;
  spendingBudgetOverLabel: string;
  spendingBudgetUnset: string;
  spendingSetBudgetButton: string;
  spendingEditBudgetButton: string;
  spendingCategoriesTitle: string;
  spendingAllCategoriesFilter: string;
  spendingFilterClear: string;
  spendingNoExpensesTitle: string;
  spendingNoExpensesSubtitle: string;
  spendingLoadError: string;
  spendingSaveError: string;
  spendingSyncDisconnected: string;
  spendingSyncCompleted: string;
  spendingSyncFailed: string;
  spendingReceiptItemsCount: string;
  spendingIpsBillBadge: string;
  spendingShowItems: string;
  spendingHideItems: string;
  spendingRemoveAccessibility: string;
  spendingJumpCurrentMonth: string;
  expenseEditorNewTitle: string;
  expenseEditorEditTitle: string;
  expenseAmountLabel: string;
  expenseAmountPlaceholder: string;
  expenseAmountRequiredError: string;
  expenseTitleLabel: string;
  expenseTitlePlaceholder: string;
  expenseTitleRequiredError: string;
  expenseCategoryLabel: string;
  expenseNewCategoryButton: string;
  expenseNewCategoryPlaceholder: string;
  expenseCreateCategoryButton: string;
  expenseDateLabel: string;
  expenseTodayPreset: string;
  expenseYesterdayPreset: string;
  expensePickDateButton: string;
  expenseNotesLabel: string;
  expenseNotesPlaceholder: string;
  expenseReceiptLinkedLabel: string;
  expenseFullReceiptTitle: string;
  expenseIpsBillTitle: string;
  expenseReceiptWhole: string;
  expenseReceiptThisPart: string;
  expenseReceiptTotalLabel: string;
  expenseDeleteButton: string;
  budgetEditorTitle: string;
  budgetTotalLabel: string;
  budgetTotalPlaceholder: string;
  budgetCategoryLimitsTitle: string;
  budgetCategoryPlaceholder: string;
  budgetMonthIndependentNote: string;
  budgetClearHint: string;
  receiptScannerTitle: string;
  receiptScannerSubtitle: string;
  receiptPermissionPrompt: string;
  receiptPermissionButton: string;
  receiptPermissionDenied: string;
  receiptOpenSettingsButton: string;
  receiptWebUnsupported: string;
  receiptTorchOn: string;
  receiptTorchOff: string;
  receiptLoading: string;
  receiptInvalidQrError: string;
  receiptNetworkError: string;
  receiptInvalidPayloadError: string;
  receiptNoItemsError: string;
  receiptScanAgainButton: string;
  receiptReviewTitle: string;
  receiptDuplicateWarning: string;
  receiptInvoiceLabel: string;
  receiptModeOneExpense: string;
  receiptModeSplitCategory: string;
  receiptAssignAllLabel: string;
  receiptLineItemsTitle: string;
  receiptSplitSummaryTitle: string;
  receiptImportButton: string;
  receiptImportSplitButton: string;
  ipsReviewTitle: string;
  ipsBadgeLabel: string;
  ipsAccountLabel: string;
  ipsPurposeLabel: string;
  ipsReferenceLabel: string;
  ipsDuplicateWarning: string;
  ipsMissingAmountHint: string;
  ipsImportButton: string;
  ipsInvalidQrError: string;
  ipsUnsupportedKindError: string;
  ipsUnsupportedCurrencyError: string;
  expenseCategoryAutoBadge: string;
  receiptMixedCategoriesHint: string;
  receiptSwitchToSplitButton: string;
  createdAddedPrefix: string;
  profileNameTitle: string;
  profileNameSubtitle: string;
  profileNamePlaceholder: string;
  profileNameSaveButton: string;
  profileNameSavedMessage: string;
  profileNameSaveError: string;
  defaultShoppingListName: string;
  newListButton: string;
  editListAccessibility: string;
  listEditorNewTitle: string;
  listEditorEditTitle: string;
  listNameLabel: string;
  listNamePlaceholder: string;
  listNameRequiredError: string;
  listColorLabel: string;
  listDefaultCannotDeleteNote: string;
  listDeleteButton: string;
  listDeleteConfirmTitle: string;
  listDeleteConfirmEmpty: string;
  listDeleteConfirmWithItems: string;
  listDeleteConfirmButton: string;
  moveItemAccessibility: string;
  moveItemTitle: string;
  addLabelToList: string;
  googleTasksTitle: string;
  googleTasksSubtitle: string;
  googleTasksConnectedStatus: string;
  googleTasksDisconnectedStatus: string;
  googleTasksVoiceTip: string;
  googleTasksConnectButton: string;
  googleTasksReconnectButton: string;
  googleTasksDisconnectButton: string;
  googleTasksImportNowButton: string;
  googleTasksFilterModeLabel: string;
  googleTasksFilterPrefix: string;
  googleTasksFilterAll: string;
  googleTasksPrefixLabel: string;
  googleTasksPrefixPlaceholder: string;
  googleTasksPrefixExample: string;
  googleTasksPrefixEmptyError: string;
  googleTasksTargetListLabel: string;
  googleTasksSplitTitle: string;
  googleTasksSplitSubtitle: string;
  googleTasksImportedMessage: string;
  googleTasksNoNewItemsMessage: string;
  googleTasksNoOpenTasksMessage: string;
  googleTasksNoMatchDiagnosticMessage: string;
  googleTasksAlreadyOnListMessage: string;
  googleTasksDisconnectedMessage: string;
  googleTasksLastCheckedLabel: string;
  googleTasksAutoImportNote: string;
  googleTasksActionError: string;
  googleTasksCompleteWarning: string;
}

export const translations: Record<Language, Translation> = {
  sr: {
    navShopping: 'Liste',
    navTasks: 'Zadaci',
    navSpending: 'Troškovi',
    navSettings: 'Podešavanja',
    brand: 'PARTNERKO',
    heroTitle: 'Šta nam treba?',
    heroSubtitle: 'Sve što vam treba, na zajedničkim listama.',
    listCountSuffix: 'na listi',
    addLabel: 'Dodaj namirnicu',
    itemPlaceholder: 'Npr. mleko ili hleb',
    addButton: 'Dodaj',
    activeTitle: 'Za kupovinu',
    boughtTitle: 'Kupljeno',
    emptyTitle: 'Lista je prazna',
    emptySubtitle: 'Dodajte prvu stvar koju treba kupiti.',
    noActiveTitle: 'Sve je obavljeno',
    noActiveSubtitle: 'Dodajte još nešto kada vam zatreba.',
    syncChecking: 'Proverava se zajednička lista…',
    syncDisconnected:
      'Lista se čuva samo na ovom telefonu. Povežite Drive u podešavanjima za deljenje.',
    syncInProgress: 'Sinhronizacija…',
    syncCompleted: 'Lista je sinhronizovana.',
    syncFailed: 'Sinhronizacija nije uspela. Izmene su sačuvane na ovom telefonu.',
    syncNow: 'Sinhronizuj sada',
    syncConnect: 'Poveži Drive',
    loadError: 'Lista nije mogla da se učita. Pokušajte ponovo.',
    saveError: 'Izmena nije sačuvana. Pokušajte ponovo.',
    retry: 'Pokušaj ponovo',
    removeItem: 'Ukloni stavku',
    settingsTitle: 'Podešavanja',
    languageTitle: 'Jezik aplikacije',
    languageSubtitle: 'Izaberite jezik koji vam najviše odgovara.',
    languageSerbian: 'Srpski',
    languageEnglish: 'English',
    driveTitle: 'Zajednička lista',
    driveStatus: 'Google Drive nije povezan',
    driveDescription:
      'Stavke se trenutno čuvaju na ovom telefonu. Za deljenje liste potreban je Google OAuth i pristup zajedničkom Drive fajlu.',
    driveCreateTitle: 'Napravi zajednički fajl',
    driveCreateDescription:
      'Kreiraj Partnerko fajl u svom Drive-u. Možeš da pozoveš partnera nakon povezivanja.',
    driveCreateButton: 'Poveži Google Drive',
    driveJoinTitle: 'Pridruži se postojećoj listi',
    driveJoinDescription:
      'Unesi Drive link koji ti je partner podelio. Na iOS-u će ovo raditi samo ako Partnerko već ima pristup fajlu.',
    drivePickFileDescription:
      'Izaberi Google nalog koji ima pristup listi, pa odaberi Partnerko fajl. Možeš izabrati drugi nalog od trenutno prijavljenog.',
    drivePickFileButton: 'Izaberi iz Google Drive-a',
    driveFilePlaceholder: 'Nalepi Google Drive link ili ID fajla',
    driveJoinButton: 'Poveži listu',
    drivePartnerEmailPlaceholder: 'Google imejl partnera',
    driveShareButton: 'Podeli sa partnerom',
    driveDisconnectButton: 'Prekini vezu na ovom telefonu',
    driveConnectedAccount: 'Povezan nalog',
    driveConnectionDescription:
      'Izmene liste se sinhronizuju preko Drive-a pri otvaranju liste i nakon izmena. Kopija na telefonu radi i bez interneta.',
    driveCreatedMessage: 'Zajednički fajl je napravljen.',
    driveJoinedMessage: 'Zajednička lista je povezana.',
    driveSharedMessage: 'Partneru je poslata pozivnica za uređivanje.',
    driveDisconnectedMessage: 'Google Drive veza je uklonjena sa ovog telefona.',
    driveActionError: 'Google Drive radnja nije uspela.',
    driveLoadError: 'Google Drive veza nije mogla da se učita.',
    localTitle: 'Radi i bez interneta',
    localDescription: 'Lista ostaje dostupna na ovom uređaju i bez interneta.',
    preferenceError: 'Podešavanje nije sačuvano. Pokušajte ponovo.',
    updatesTitle: 'Ažuriranja aplikacije',
    updatesSubtitle: 'Brza ažuriranja aplikacije bez ponovnog instaliranja.',
    updatesVersionLabel: 'Verzija',
    updatesChannelLabel: 'Kanal',
    updatesSourceLabel: 'Izvor',
    updatesSourceEmbedded: 'Ugrađena verzija',
    updatesSourceOta: 'OTA ažuriranje',
    updatesCheckButton: 'Proveri ažuriranja',
    updatesRestartButton: 'Ponovo pokreni za primenu',
    updatesUpToDate: 'Aplikacija je ažurna.',
    updatesReadyMessage: 'Novo ažuriranje je preuzeto i spremno za primenu.',
    updatesCheckError: 'Provera ažuriranja nije uspela.',
    updatesDisabledNote:
      'OTA ažuriranja su aktivna u preview i produkcionim verzijama aplikacije (isključena u lokalnom razvoju i Expo Go).',
    boughtToday: 'Danas',
    boughtYesterday: 'Juče',
    notificationsTitle: 'Obaveštenja',
    notificationsSubtitle:
      'Primi obaveštenje o kupovini i lokalne podsetnike za sinhronizovane zadatke.',
    notificationsEnabled: 'Obaveštenja su uključena na ovom telefonu.',
    notificationsDisabled: 'Obaveštenja još nisu uključena.',
    notificationsDenied: 'Obaveštenja su blokirana u podešavanjima telefona.',
    notificationsUnsupported:
      'Push obaveštenja rade na fizičkom telefonu u instaliranoj verziji aplikacije.',
    notificationsEnableButton: 'Uključi obaveštenja',
    notificationsOpenSettingsButton: 'Otvori podešavanja telefona',
    notificationsError: 'Podešavanje obaveštenja nije uspelo.',
    notificationsTaskSyncNote:
      'Podsetnici za zadatke zakazuju se lokalno na ovom telefonu tek nakon sinhronizacije zadatka preko Drive-a.',
    notificationsExactSectionTitle: 'Tačno vreme podsetnika',
    notificationsExactSectionSubtitle:
      'Na Android telefonima ove dve opcije omogućavaju da podsetnici i obaveštenja stignu tačno na vreme čak i kada je ekran ugašen.',
    notificationsExactAlarmsTitle: 'Alarmi i podsetnici',
    notificationsExactAlarmsGranted: 'Dozvoljeno — podsetnici koriste tačne alarme.',
    notificationsExactAlarmsDenied: 'Nije dozvoljeno — Android može odložiti podsetnike.',
    notificationsExactAlarmsGuide:
      'Dodirni dugme ispod, zatim uključi opciju „Dozvoli podešavanje alarma i podsetnika“ za Partnerko.',
    notificationsExactAlarmsButton: 'Dozvoli tačne alarme',
    notificationsBatteryTitle: 'Optimizacija baterije',
    notificationsBatteryUnrestricted:
      'Neograničeno — aplikacija može slati obaveštenja u pozadini.',
    notificationsBatteryRestricted:
      'Ograničeno — Android može odložiti obaveštenja dok telefon miruje.',
    notificationsBatteryUnknown:
      'Proveri podešavanje baterije da obaveštenja ne bi kasnila.',
    notificationsBatteryGuide:
      'Dodirni dugme ispod i izaberi „Dozvoli“. Ako se otvore podešavanja telefona, izaberi Baterija → Neograničeno.',
    notificationsBatteryButton: 'Isključi optimizaciju baterije',
    notificationsBatteryOemHint:
      'Na Samsung, Xiaomi i sličnim telefonima po potrebi otvori Podešavanja aplikacije → Baterija → Neograničeno.',
    notificationsOpenAppInfoButton: 'Otvori podešavanja aplikacije',
    tasksExactBannerTitle: 'Podesi tačno vreme podsetnika',
    tasksExactBannerBoth:
      'Da bi podsetnici stizali tačno na vreme, uključi „Alarme i podsetnike“ i isključi optimizaciju baterije.',
    tasksExactBannerAlarmOnly:
      'Dozvoli „Alarme i podsetnike“ da Android ne bi odlagao zakazane podsetnike.',
    tasksExactBannerBatteryOnly:
      'Isključi optimizaciju baterije da podsetnici i obaveštenja ne bi kasnili dok je ekran ugašen.',
    tasksExactBannerGuideButton: 'Vodič u podešavanjima',
    tasksHeroTitle: 'Zajednički zadaci',
    tasksHeroSubtitle: 'Dogovori, obaveze i ponavljajući podsetnici za oba telefona.',
    tasksNewButton: 'Novi zadatak',
    tasksUpcomingTitle: 'Predstojeći',
    tasksCompletedTitle: 'Završeno',
    tasksCountSuffix: 'zadataka',
    tasksEmptyTitle: 'Nema zadataka',
    tasksEmptySubtitle: 'Dodaj prvi zadatak, rok ili podsetnik koji želite da pratite zajedno.',
    tasksNoUpcomingTitle: 'Sve je obavljeno',
    tasksNoUpcomingSubtitle: 'Dodaj novi zadatak kada vam nešto zatreba.',
    tasksLoadError: 'Zadaci nisu mogli da se učitaju. Pokušajte ponovo.',
    tasksSaveError: 'Zadatak nije sačuvan. Pokušajte ponovo.',
    tasksSyncDisconnected:
      'Zadaci se čuvaju samo na ovom telefonu. Poveži Drive u podešavanjima da bi ih delili i zakazivali podsetnike na oba telefona.',
    tasksSyncCompleted: 'Zadaci i podsetnici su sinhronizovani.',
    tasksSyncFailed: 'Sinhronizacija zadataka nije uspela. Izmene su sačuvane na ovom telefonu.',
    tasksSyncBeforeNotifyNote:
      'Svaki telefon zakazuje svoje lokalne podsetnike tek kada sinhronizuje zadatke preko Drive-a.',
    tasksPermissionBannerTitle: 'Uključi obaveštenja za podsetnike',
    tasksPermissionBannerSubtitle:
      'Bez dozvole za obaveštenja ovaj telefon ne može da prikaže zakazane podsetnike za zadatke.',
    tasksDateToday: 'Danas',
    tasksDateTomorrow: 'Sutra',
    tasksDateYesterday: 'Juče',
    tasksOverdueLabel: 'Kasni',
    tasksReminderPrefix: 'Podsetnik',
    tasksRemoveAccessibility: 'Ukloni zadatak',
    tasksAdvancedMessage: 'Pomereno na sledeći termin',
    tasksUndoButton: 'Vrati',
    taskEditorNewTitle: 'Novi zadatak',
    taskEditorEditTitle: 'Izmeni zadatak',
    taskTitleLabel: 'Naziv zadatka',
    taskTitlePlaceholder: 'Npr. Plati struju ili servis kotla',
    taskTitleRequiredError: 'Unesi naziv zadatka.',
    taskNotesLabel: 'Napomena (opciono)',
    taskNotesPlaceholder: 'Dodatni detalji…',
    taskDueDateLabel: 'Rok',
    taskDueTimeLabel: 'Vreme',
    taskDueTodayPreset: 'Danas',
    taskDueTomorrowPreset: 'Sutra',
    taskDueClearButton: 'Bez roka',
    taskPickDateButton: 'Izaberi datum',
    taskPickTimeButton: 'Izaberi vreme',
    taskReminderLabel: 'Podsetnik',
    taskReminderOffPreset: 'Bez podsetnika',
    taskReminderAtDuePreset: 'U vreme roka',
    taskReminderHourBeforePreset: '1 sat pre',
    taskReminderTomorrowMorningPreset: 'Sutra u 09:00',
    taskReminderCustomButton: 'Prilagođeno vreme',
    taskReminderSyncNote:
      'Partnerov telefon će zakazati ovaj lokalni podsetnik nakon sledeće sinhronizacije.',
    taskRecurrenceLabel: 'Ponavljanje',
    taskRecurrenceOneTime: 'Jednokratno',
    taskRecurrenceDaily: 'Dnevno',
    taskRecurrenceWeekly: 'Nedeljno',
    taskRecurrenceMonthly: 'Mesečno',
    taskRecurrenceEveryThreeMonths: 'Na 3 meseca',
    taskRecurrenceCustom: 'Prilagođeno',
    taskRecurrenceEveryPrefix: 'Svakih',
    taskRecurrenceDaysUnit: 'Dana',
    taskRecurrenceWeeksUnit: 'Nedelja',
    taskRecurrenceMonthsUnit: 'Meseci',
    taskRecurrenceDueNote:
      'Kada označiš ponavljajući zadatak kao završen, rok i podsetnik se automatski pomeraju na sledeći termin.',
    taskSaveButton: 'Sačuvaj',
    taskCancelButton: 'Otkaži',
    taskDeleteButton: 'Obriši zadatak',
    taskDeleteConfirmTitle: 'Obrisati ovaj zadatak?',
    taskDeleteConfirmBody: 'Zadatak i njegov podsetnik biće uklonjeni sa oba telefona.',
    taskDeleteConfirmButton: 'Potvrdi brisanje',
    taskDoneButton: 'Gotovo',
    taskAddDateTime: 'Dodaj datum i vreme',
    taskScheduleSheetTitle: 'Datum i vreme',
    taskAlertSheetTitle: 'Vreme podsetnika',
    taskSetTimeLabel: 'Podesi vreme',
    taskRepeatNoneLabel: 'Ne ponavlja se',
    taskAlertLabel: 'Podsetnik',
    taskAlertAtDue: 'U vreme zadatka',
    taskAlert15MinBefore: '15 min pre',
    taskAlert1HourBefore: '1 sat pre',
    taskAlertDayBefore9Am: 'Dan ranije u 09:00',
    taskAlert1DayBefore: '1 dan pre',
    taskAlertCustom: 'Izaberi datum i vreme…',
    taskAlertNone: 'Bez podsetnika',
    taskClearAccessibility: 'Ukloni',
    taskPrevMonthAccessibility: 'Prethodni mesec',
    taskNextMonthAccessibility: 'Sledeći mesec',
    spendingHeroTitle: 'Zajednički troškovi',
    spendingHeroSubtitle: 'Praćenje potrošnje, mesečnih budžeta, fiskalnih i IPS računa.',
    spendingScanReceiptButton: 'Skeniraj račun',
    spendingAddButton: 'Dodaj trošak',
    spendingMonthTotalLabel: 'Potrošeno ovog meseca',
    spendingBudgetRemainingLabel: 'Preostalo od budžeta',
    spendingBudgetOverLabel: 'Prekoračeno za',
    spendingBudgetUnset: 'Budžet za ovaj mesec nije postavljen.',
    spendingSetBudgetButton: 'Postavi budžet',
    spendingEditBudgetButton: 'Izmeni budžet',
    spendingCategoriesTitle: 'Po kategorijama',
    spendingAllCategoriesFilter: 'Sve',
    spendingFilterClear: 'Prikaži sve',
    spendingNoExpensesTitle: 'Nema troškova za ovaj mesec',
    spendingNoExpensesSubtitle: 'Dodaj trošak ručno ili skeniraj QR kod sa fiskalnog ili IPS računa.',
    spendingLoadError: 'Troškovi nisu mogli da se učitaju. Pokušajte ponovo.',
    spendingSaveError: 'Trošak nije sačuvan. Pokušajte ponovo.',
    spendingSyncDisconnected:
      'Troškovi i budžeti se čuvaju samo na ovom telefonu. Poveži Drive u podešavanjima da bi ih delili.',
    spendingSyncCompleted: 'Troškovi i budžeti su sinhronizovani.',
    spendingSyncFailed: 'Sinhronizacija troškova nije uspela. Izmene su sačuvane na ovom telefonu.',
    spendingReceiptItemsCount: 'stavki sa računa',
    spendingIpsBillBadge: 'IPS račun',
    spendingShowItems: 'Prikaži stavke',
    spendingHideItems: 'Sakrij stavke',
    spendingRemoveAccessibility: 'Obriši trošak',
    spendingJumpCurrentMonth: 'Ovaj mesec',
    expenseEditorNewTitle: 'Novi trošak',
    expenseEditorEditTitle: 'Izmeni trošak',
    expenseAmountLabel: 'Iznos (RSD)',
    expenseAmountPlaceholder: 'Npr. 1250',
    expenseAmountRequiredError: 'Unesi ispravan iznos veći od 0.',
    expenseTitleLabel: 'Naziv ili prodavnica',
    expenseTitlePlaceholder: 'Npr. Maxi nabavka ili Infostan',
    expenseTitleRequiredError: 'Unesi naziv troška.',
    expenseCategoryLabel: 'Kategorija',
    expenseNewCategoryButton: 'Nova kategorija',
    expenseNewCategoryPlaceholder: 'Naziv kategorije',
    expenseCreateCategoryButton: 'Dodaj kategoriju',
    expenseDateLabel: 'Datum',
    expenseTodayPreset: 'Danas',
    expenseYesterdayPreset: 'Juče',
    expensePickDateButton: 'Izaberi datum',
    expenseNotesLabel: 'Napomena (opciono)',
    expenseNotesPlaceholder: 'Dodatni detalji…',
    expenseReceiptLinkedLabel: 'Povezan fiskalni račun',
    expenseFullReceiptTitle: 'Fiskalni račun',
    expenseIpsBillTitle: 'IPS račun',
    expenseReceiptWhole: 'Ceo račun',
    expenseReceiptThisPart: 'Ovaj trošak',
    expenseReceiptTotalLabel: 'Ukupno',
    expenseDeleteButton: 'Obriši trošak',
    budgetEditorTitle: 'Budžet za mesec',
    budgetTotalLabel: 'Ukupan mesečni budžet (RSD)',
    budgetTotalPlaceholder: 'Npr. 85000',
    budgetCategoryLimitsTitle: 'Opcioni limiti po kategorijama',
    budgetCategoryPlaceholder: 'Bez limita',
    budgetMonthIndependentNote:
      'Budžet se podešava posebno za izabrani mesec i ne kopira se automatski u druge mesece.',
    budgetClearHint: 'Ostavi prazno za uklanjanje limita.',
    receiptScannerTitle: 'Skeniraj QR kod',
    receiptScannerSubtitle: 'Usmeri kameru na QR kod sa fiskalnog računa ili IPS uplatnice.',
    receiptPermissionPrompt: 'Partnerku treba pristup kameri da bi skenirao QR kod sa računa.',
    receiptPermissionButton: 'Dozvoli kameru',
    receiptPermissionDenied:
      'Pristup kameri je odbijen. Omogući kameru u podešavanjima telefona da skeniraš račune.',
    receiptOpenSettingsButton: 'Otvori podešavanja',
    receiptWebUnsupported:
      'Skeniranje QR koda kamerom dostupno je u mobilnoj aplikaciji (Android / iOS).',
    receiptTorchOn: 'Blic uključen',
    receiptTorchOff: 'Blic',
    receiptLoading: 'Proveravam račun kod Poreske uprave…',
    receiptInvalidQrError: 'Ovaj QR kod nije srpski fiskalni račun niti NBS IPS kod za plaćanje.',
    receiptNetworkError:
      'Provera računa nije uspela. Proveri internet konekciju i pokušaj ponovo.',
    receiptInvalidPayloadError: 'Poreska uprava nije vratila validan račun za ovaj QR kod.',
    receiptNoItemsError: 'Na ovom računu nisu pronađene pojedinačne stavke.',
    receiptScanAgainButton: 'Skeniraj ponovo',
    receiptReviewTitle: 'Pregled računa',
    receiptDuplicateWarning: 'Račun sa ovim brojem je već zabeležen u troškovima.',
    receiptInvoiceLabel: 'Broj računa',
    receiptModeOneExpense: 'Kao jedan trošak',
    receiptModeSplitCategory: 'Podeli po kategorijama',
    receiptAssignAllLabel: 'Dodeli svim stavkama:',
    receiptLineItemsTitle: 'Stavke sa računa',
    receiptSplitSummaryTitle: 'Zbir po kategorijama',
    receiptImportButton: 'Sačuvaj račun',
    receiptImportSplitButton: 'Sačuvaj po kategorijama',
    ipsReviewTitle: 'Pregled IPS računa',
    ipsBadgeLabel: 'NBS IPS',
    ipsAccountLabel: 'Račun primaoca',
    ipsPurposeLabel: 'Svrha',
    ipsReferenceLabel: 'Poziv na broj',
    ipsDuplicateWarning: 'Ovaj IPS račun je već zabeležen u izabranom mesecu.',
    ipsMissingAmountHint: 'IPS kod nema upisan iznos — unesi iznos računa ispod.',
    ipsImportButton: 'Sačuvaj račun',
    ipsInvalidQrError: 'Ovaj NBS IPS QR kod nije ispravan ili mu nedostaju obavezni podaci.',
    ipsUnsupportedKindError:
      'Podržani su samo IPS QR kodovi sa računa i prodajnih mesta (K:PR, K:PT, K:EK).',
    ipsUnsupportedCurrencyError: 'Podržani su samo IPS računi u RSD valuti.',
    expenseCategoryAutoBadge: 'Auto',
    receiptMixedCategoriesHint: 'Prepoznato više kategorija',
    receiptSwitchToSplitButton: 'Podeli po kategorijama',
    createdAddedPrefix: 'Dodato',
    profileNameTitle: 'Tvoje ime',
    profileNameSubtitle:
      'Prikazuje se na stavkama, zadacima i troškovima koje dodaš. Ako je prazno, koristi se ime sa Google naloga.',
    profileNamePlaceholder: 'npr. Milan',
    profileNameSaveButton: 'Sačuvaj ime',
    profileNameSavedMessage: 'Ime je sačuvano za nove stavke.',
    profileNameSaveError: 'Nije moguće sačuvati ime.',
    defaultShoppingListName: 'Glavna lista',
    newListButton: 'Nova lista',
    editListAccessibility: 'Izmeni listu',
    listEditorNewTitle: 'Nova lista',
    listEditorEditTitle: 'Izmeni listu',
    listNameLabel: 'Naziv liste',
    listNamePlaceholder: 'Npr. Apoteka, DM, IKEA',
    listNameRequiredError: 'Unesi naziv liste.',
    listColorLabel: 'Boja liste',
    listDefaultCannotDeleteNote:
      'Glavna lista se ne može obrisati, ali možeš da joj promeniš naziv i boju.',
    listDeleteButton: 'Obriši listu',
    listDeleteConfirmTitle: 'Obrisati ovu listu?',
    listDeleteConfirmEmpty: 'Ova lista će biti uklonjena sa oba telefona.',
    listDeleteConfirmWithItems:
      'Obrisati listu zajedno sa njenim stavkama? Ova izmena će se sinhronizovati na oba telefona.',
    listDeleteConfirmButton: 'Potvrdi brisanje',
    moveItemAccessibility: 'Premesti u drugu listu',
    moveItemTitle: 'Premesti u listu',
    addLabelToList: 'Dodaj u',
    googleTasksTitle: 'Glasovni unos (Google Tasks)',
    googleTasksSubtitle:
      'Reci „Hey Google“ da dodaš stavku u Google Tasks i Partnerko će je automatski uvesti na listu za kupovinu.',
    googleTasksConnectedStatus: 'Povezano za automatski uvoz',
    googleTasksDisconnectedStatus: 'Nije povezano',
    googleTasksVoiceTip:
      'Savet: reci „Hey Google, add Partnerko milk and eggs to my tasks“ ili na srpskom sa prefiksom „Kupiti“.',
    googleTasksConnectButton: 'Poveži Google Tasks',
    googleTasksReconnectButton: 'Poveži ponovo',
    googleTasksDisconnectButton: 'Prekini vezu',
    googleTasksImportNowButton: 'Uvezi sada',
    googleTasksFilterModeLabel: 'Šta da uvozim iz „My Tasks“?',
    googleTasksFilterPrefix: 'Samo sa prefiksom',
    googleTasksFilterAll: 'Sve zadatke',
    googleTasksPrefixLabel: 'Ključne reči (odvojene zarezom)',
    googleTasksPrefixPlaceholder: 'Npr. Partnerko, kupiti, buy',
    googleTasksPrefixExample: 'Primer: reci „{prefix} mleko i hleb“.',
    googleTasksPrefixEmptyError: 'Unesi bar jednu ključnu reč ili prebaci na „Sve zadatke“.',
    googleTasksTargetListLabel: 'Lista za uvoz',
    googleTasksSplitTitle: 'Razdvoji više stavki',
    googleTasksSplitSubtitle: 'Npr. „mleko, hleb i jaja“ postaju 3 odvojene stavke.',
    googleTasksImportedMessage: 'Uvezeno stavki: {count}.',
    googleTasksNoNewItemsMessage: 'Nema novih stavki za uvoz iz Google Tasks.',
    googleTasksNoOpenTasksMessage: 'Nema otvorenih zadataka u Google Tasks za {email}.',
    googleTasksNoMatchDiagnosticMessage:
      'Provereno otvorenih zadataka: {count}, nijedan ne odgovara ključnim rečima (npr. „{sample}“).',
    googleTasksAlreadyOnListMessage:
      'Prepoznate stavke su već na listi za kupovinu (preskočeno: {count}) i označene su kao završene u Google Tasks.',
    googleTasksDisconnectedMessage: 'Uvoz iz Google Tasks je isključen.',
    googleTasksLastCheckedLabel: 'Poslednja provera:',
    googleTasksAutoImportNote:
      'Uvezene stavke se označavaju kao završene u Google Tasks (ne brišu se). Uvoz radi automatski kada otvoriš ili sinhronizuješ Partnerko.',
    googleTasksActionError: 'Google Tasks uvoz nije uspeo:',
    googleTasksCompleteWarning:
      'Stavke su uvezene, ali neke nisu mogle da se označe kao završene u Google Tasks. Pokušaćemo ponovo pri sledećem uvozu.',
  },
  en: {
    navShopping: 'Lists',
    navTasks: 'Tasks',
    navSpending: 'Spending',
    navSettings: 'Settings',
    brand: 'PARTNERKO',
    heroTitle: 'What do we need?',
    heroSubtitle: 'Everything you need, organized in shared lists.',
    listCountSuffix: 'on your list',
    addLabel: 'Add an item',
    itemPlaceholder: 'e.g. milk or bread',
    addButton: 'Add',
    activeTitle: 'To buy',
    boughtTitle: 'Bought',
    emptyTitle: 'Your list is empty',
    emptySubtitle: 'Add the first thing you need to pick up.',
    noActiveTitle: 'All done',
    noActiveSubtitle: 'Add something else whenever you need it.',
    syncChecking: 'Checking the shared list…',
    syncDisconnected:
      'This list is only saved on this phone. Connect Drive in Settings to share it.',
    syncInProgress: 'Syncing…',
    syncCompleted: 'The list is up to date.',
    syncFailed: 'Sync failed. Your changes are saved on this phone.',
    syncNow: 'Sync now',
    syncConnect: 'Connect Drive',
    loadError: 'Could not load the list. Please try again.',
    saveError: 'Your change was not saved. Please try again.',
    retry: 'Retry',
    removeItem: 'Remove item',
    settingsTitle: 'Settings',
    languageTitle: 'App language',
    languageSubtitle: 'Choose the language that feels right.',
    languageSerbian: 'Srpski',
    languageEnglish: 'English',
    driveTitle: 'Shared list',
    driveStatus: 'Google Drive not connected',
    driveDescription:
      'Items are currently saved on this phone. Sharing the list requires Google OAuth and access to a shared Drive file.',
    driveCreateTitle: 'Create a shared file',
    driveCreateDescription:
      'Create the Partnerko file in your Drive. You can invite your partner after connecting.',
    driveCreateButton: 'Connect Google Drive',
    driveJoinTitle: 'Join an existing list',
    driveJoinDescription:
      'Enter the Drive link your partner shared. On iOS, this only works if Partnerko already has access to the file.',
    drivePickFileDescription:
      'Choose the Google account that has access to the list, then select the Partnerko file. You can choose a different account from the one already signed in.',
    drivePickFileButton: 'Choose from Google Drive',
    driveFilePlaceholder: 'Paste a Google Drive link or file ID',
    driveJoinButton: 'Connect list',
    drivePartnerEmailPlaceholder: 'Partner’s Google email',
    driveShareButton: 'Share with partner',
    driveDisconnectButton: 'Disconnect on this phone',
    driveConnectedAccount: 'Connected account',
    driveConnectionDescription:
      'List changes sync through Drive when you open the list and after edits. A copy on this phone remains available offline.',
    driveCreatedMessage: 'The shared file was created.',
    driveJoinedMessage: 'The shared list was connected.',
    driveSharedMessage: 'An edit invitation was sent to your partner.',
    driveDisconnectedMessage: 'Google Drive was disconnected on this phone.',
    driveActionError: 'The Google Drive action failed.',
    driveLoadError: 'Could not load the Google Drive connection.',
    localTitle: 'Works offline',
    localDescription: 'The list remains available on this device when you are offline.',
    preferenceError: 'Could not save this setting. Please try again.',
    updatesTitle: 'App updates',
    updatesSubtitle: 'Quick over-the-air updates without reinstalling the app.',
    updatesVersionLabel: 'Version',
    updatesChannelLabel: 'Channel',
    updatesSourceLabel: 'Source',
    updatesSourceEmbedded: 'Built-in release',
    updatesSourceOta: 'OTA update',
    updatesCheckButton: 'Check for updates',
    updatesRestartButton: 'Restart to apply',
    updatesUpToDate: 'The app is up to date.',
    updatesReadyMessage: 'A new update is downloaded and ready to apply.',
    updatesCheckError: 'Could not check for updates.',
    updatesDisabledNote:
      'Over-the-air updates are active in preview and production builds (disabled in local development and Expo Go).',
    boughtToday: 'Today',
    boughtYesterday: 'Yesterday',
    notificationsTitle: 'Notifications',
    notificationsSubtitle:
      'Get shopping activity alerts and local reminders for synced tasks.',
    notificationsEnabled: 'Notifications are enabled on this phone.',
    notificationsDisabled: 'Notifications are not enabled yet.',
    notificationsDenied: 'Notifications are blocked in your phone settings.',
    notificationsUnsupported: 'Push notifications require a physical device build.',
    notificationsEnableButton: 'Enable notifications',
    notificationsOpenSettingsButton: 'Open phone settings',
    notificationsError: 'Could not configure notifications.',
    notificationsTaskSyncNote:
      'Task reminders are scheduled locally on each phone only after that phone syncs the task from Drive.',
    notificationsExactSectionTitle: 'Exact-time reminders',
    notificationsExactSectionSubtitle:
      'On Android, these two settings ensure reminders and alerts arrive at the exact time even when the screen is off.',
    notificationsExactAlarmsTitle: 'Alarms & reminders',
    notificationsExactAlarmsGranted: 'Allowed — reminders use exact alarms.',
    notificationsExactAlarmsDenied: 'Not allowed — Android may delay reminders.',
    notificationsExactAlarmsGuide:
      'Tap below, then turn on “Allow setting alarms and reminders” for Partnerko.',
    notificationsExactAlarmsButton: 'Allow exact alarms',
    notificationsBatteryTitle: 'Battery optimization',
    notificationsBatteryUnrestricted: 'Unrestricted — background delivery is allowed.',
    notificationsBatteryRestricted:
      'Restricted — Android may delay notifications while asleep.',
    notificationsBatteryUnknown: 'Check battery settings so notifications are not delayed.',
    notificationsBatteryGuide:
      'Tap below and choose Allow. If phone settings open instead, go to Battery → Unrestricted.',
    notificationsBatteryButton: 'Disable battery optimization',
    notificationsBatteryOemHint:
      'On Samsung, Xiaomi, and similar phones, you can also check App info → Battery → Unrestricted.',
    notificationsOpenAppInfoButton: 'Open Partnerko app info',
    tasksExactBannerTitle: 'Enable exact-time reminders',
    tasksExactBannerBoth:
      'For on-time reminders, allow Alarms & reminders and disable battery optimization.',
    tasksExactBannerAlarmOnly:
      'Allow Alarms & reminders so Android does not delay scheduled reminders.',
    tasksExactBannerBatteryOnly:
      'Disable battery optimization so reminders and alerts are not delayed while the screen is off.',
    tasksExactBannerGuideButton: 'View setup guide',
    tasksHeroTitle: 'Shared tasks',
    tasksHeroSubtitle: 'Chores, plans, and recurring reminders for both phones.',
    tasksNewButton: 'New task',
    tasksUpcomingTitle: 'Upcoming',
    tasksCompletedTitle: 'Completed',
    tasksCountSuffix: 'tasks',
    tasksEmptyTitle: 'No tasks yet',
    tasksEmptySubtitle: 'Add your first shared task, due date, or reminder.',
    tasksNoUpcomingTitle: 'All caught up',
    tasksNoUpcomingSubtitle: 'Add a new task whenever something comes up.',
    tasksLoadError: 'Could not load tasks. Please try again.',
    tasksSaveError: 'Could not save task. Please try again.',
    tasksSyncDisconnected:
      'Tasks are only saved on this phone. Connect Drive in Settings to share them and schedule reminders on both phones.',
    tasksSyncCompleted: 'Tasks and reminders are up to date.',
    tasksSyncFailed: 'Task sync failed. Your changes are saved on this phone.',
    tasksSyncBeforeNotifyNote:
      'Each phone schedules its own local reminders only after syncing tasks through Drive.',
    tasksPermissionBannerTitle: 'Enable notifications for reminders',
    tasksPermissionBannerSubtitle:
      'Without notification permission, this phone cannot show scheduled task reminders.',
    tasksDateToday: 'Today',
    tasksDateTomorrow: 'Tomorrow',
    tasksDateYesterday: 'Yesterday',
    tasksOverdueLabel: 'Overdue',
    tasksReminderPrefix: 'Reminder',
    tasksRemoveAccessibility: 'Remove task',
    tasksAdvancedMessage: 'Moved to next occurrence',
    tasksUndoButton: 'Undo',
    taskEditorNewTitle: 'New task',
    taskEditorEditTitle: 'Edit task',
    taskTitleLabel: 'Task title',
    taskTitlePlaceholder: 'e.g. Pay electricity or boiler service',
    taskTitleRequiredError: 'Enter a task title.',
    taskNotesLabel: 'Notes (optional)',
    taskNotesPlaceholder: 'Extra details…',
    taskDueDateLabel: 'Due date',
    taskDueTimeLabel: 'Time',
    taskDueTodayPreset: 'Today',
    taskDueTomorrowPreset: 'Tomorrow',
    taskDueClearButton: 'No due date',
    taskPickDateButton: 'Pick date',
    taskPickTimeButton: 'Pick time',
    taskReminderLabel: 'Reminder',
    taskReminderOffPreset: 'No reminder',
    taskReminderAtDuePreset: 'At due time',
    taskReminderHourBeforePreset: '1 hour before',
    taskReminderTomorrowMorningPreset: 'Tomorrow 09:00',
    taskReminderCustomButton: 'Custom time',
    taskReminderSyncNote:
      'Your partner’s phone will schedule this local reminder after its next sync.',
    taskRecurrenceLabel: 'Repeat',
    taskRecurrenceOneTime: 'One-time',
    taskRecurrenceDaily: 'Daily',
    taskRecurrenceWeekly: 'Weekly',
    taskRecurrenceMonthly: 'Monthly',
    taskRecurrenceEveryThreeMonths: 'Every 3 months',
    taskRecurrenceCustom: 'Custom',
    taskRecurrenceEveryPrefix: 'Every',
    taskRecurrenceDaysUnit: 'Days',
    taskRecurrenceWeeksUnit: 'Weeks',
    taskRecurrenceMonthsUnit: 'Months',
    taskRecurrenceDueNote:
      'When you complete a recurring task, its due date and reminder advance automatically to the next occurrence.',
    taskSaveButton: 'Save',
    taskCancelButton: 'Cancel',
    taskDeleteButton: 'Delete task',
    taskDeleteConfirmTitle: 'Delete this task?',
    taskDeleteConfirmBody: 'This task and its reminder will be removed from both phones.',
    taskDeleteConfirmButton: 'Confirm delete',
    taskDoneButton: 'Done',
    taskAddDateTime: 'Add date/time',
    taskScheduleSheetTitle: 'Date & time',
    taskAlertSheetTitle: 'Alert date & time',
    taskSetTimeLabel: 'Set time',
    taskRepeatNoneLabel: 'Does not repeat',
    taskAlertLabel: 'Alert',
    taskAlertAtDue: 'At task time',
    taskAlert15MinBefore: '15 minutes before',
    taskAlert1HourBefore: '1 hour before',
    taskAlertDayBefore9Am: 'Day before at 09:00',
    taskAlert1DayBefore: '1 day before',
    taskAlertCustom: 'Custom date & time…',
    taskAlertNone: 'No alert',
    taskClearAccessibility: 'Clear',
    taskPrevMonthAccessibility: 'Previous month',
    taskNextMonthAccessibility: 'Next month',
    spendingHeroTitle: 'Shared spending',
    spendingHeroSubtitle: 'Track household expenses, monthly budgets, receipts, and IPS bills.',
    spendingScanReceiptButton: 'Scan QR',
    spendingAddButton: 'Add expense',
    spendingMonthTotalLabel: 'Spent this month',
    spendingBudgetRemainingLabel: 'Left in budget',
    spendingBudgetOverLabel: 'Over budget by',
    spendingBudgetUnset: 'No budget set for this month yet.',
    spendingSetBudgetButton: 'Set budget',
    spendingEditBudgetButton: 'Edit budget',
    spendingCategoriesTitle: 'By category',
    spendingAllCategoriesFilter: 'All',
    spendingFilterClear: 'Show all',
    spendingNoExpensesTitle: 'No expenses for this month',
    spendingNoExpensesSubtitle:
      'Add an expense manually or scan a fiscal receipt or IPS bill QR code.',
    spendingLoadError: 'Could not load expenses. Please try again.',
    spendingSaveError: 'Could not save expense. Please try again.',
    spendingSyncDisconnected:
      'Expenses and budgets are only saved on this phone. Connect Drive in Settings to share them.',
    spendingSyncCompleted: 'Expenses and budgets are up to date.',
    spendingSyncFailed: 'Expense sync failed. Your changes are saved on this phone.',
    spendingReceiptItemsCount: 'receipt items',
    spendingIpsBillBadge: 'IPS bill',
    spendingShowItems: 'Show items',
    spendingHideItems: 'Hide items',
    spendingRemoveAccessibility: 'Delete expense',
    spendingJumpCurrentMonth: 'This month',
    expenseEditorNewTitle: 'New expense',
    expenseEditorEditTitle: 'Edit expense',
    expenseAmountLabel: 'Amount (RSD)',
    expenseAmountPlaceholder: 'e.g. 1250',
    expenseAmountRequiredError: 'Enter a valid amount greater than 0.',
    expenseTitleLabel: 'Title or merchant',
    expenseTitlePlaceholder: 'e.g. Maxi groceries or electricity bill',
    expenseTitleRequiredError: 'Enter an expense title.',
    expenseCategoryLabel: 'Category',
    expenseNewCategoryButton: 'New category',
    expenseNewCategoryPlaceholder: 'Category name',
    expenseCreateCategoryButton: 'Add category',
    expenseDateLabel: 'Date',
    expenseTodayPreset: 'Today',
    expenseYesterdayPreset: 'Yesterday',
    expensePickDateButton: 'Pick date',
    expenseNotesLabel: 'Notes (optional)',
    expenseNotesPlaceholder: 'Extra details…',
    expenseReceiptLinkedLabel: 'Linked fiscal receipt',
    expenseFullReceiptTitle: 'Fiscal receipt',
    expenseIpsBillTitle: 'IPS bill',
    expenseReceiptWhole: 'Full receipt',
    expenseReceiptThisPart: 'This expense',
    expenseReceiptTotalLabel: 'Total',
    expenseDeleteButton: 'Delete expense',
    budgetEditorTitle: 'Monthly budget',
    budgetTotalLabel: 'Total household budget (RSD)',
    budgetTotalPlaceholder: 'e.g. 85000',
    budgetCategoryLimitsTitle: 'Optional per-category limits',
    budgetCategoryPlaceholder: 'No limit',
    budgetMonthIndependentNote:
      'Budgets are set independently for the selected month and do not carry over automatically.',
    budgetClearHint: 'Leave empty to remove a limit.',
    receiptScannerTitle: 'Scan QR code',
    receiptScannerSubtitle: 'Point the camera at a Serbian fiscal receipt or NBS IPS bill QR code.',
    receiptPermissionPrompt: 'Partnerko needs camera access to scan receipt QR codes.',
    receiptPermissionButton: 'Allow camera',
    receiptPermissionDenied:
      'Camera access was denied. Enable camera access in phone settings to scan receipts.',
    receiptOpenSettingsButton: 'Open settings',
    receiptWebUnsupported:
      'Camera QR scanning is available in the mobile app build (Android / iOS).',
    receiptTorchOn: 'Flash on',
    receiptTorchOff: 'Flash',
    receiptLoading: 'Verifying receipt with Tax Authority…',
    receiptInvalidQrError:
      'This QR code is not a Serbian fiscal receipt or NBS IPS payment code.',
    receiptNetworkError:
      'Could not verify this receipt. Check your internet connection and try again.',
    receiptInvalidPayloadError: 'Tax Authority did not return a valid receipt for this QR code.',
    receiptNoItemsError: 'No itemized lines were found on this receipt.',
    receiptScanAgainButton: 'Scan again',
    receiptReviewTitle: 'Review receipt',
    receiptDuplicateWarning: 'A receipt with this invoice number is already recorded.',
    receiptInvoiceLabel: 'Invoice',
    receiptModeOneExpense: 'One expense',
    receiptModeSplitCategory: 'Split by category',
    receiptAssignAllLabel: 'Assign all items:',
    receiptLineItemsTitle: 'Receipt items',
    receiptSplitSummaryTitle: 'Totals by category',
    receiptImportButton: 'Save receipt',
    receiptImportSplitButton: 'Save split expenses',
    ipsReviewTitle: 'Review IPS bill',
    ipsBadgeLabel: 'NBS IPS',
    ipsAccountLabel: 'Payee account',
    ipsPurposeLabel: 'Purpose',
    ipsReferenceLabel: 'Reference',
    ipsDuplicateWarning: 'This IPS bill is already recorded in the selected month.',
    ipsMissingAmountHint: 'This IPS code has no preset amount — enter the bill amount below.',
    ipsImportButton: 'Save bill',
    ipsInvalidQrError: 'This NBS IPS QR code is invalid or missing required payment fields.',
    ipsUnsupportedKindError: 'Only IPS bill and merchant QR codes (K:PR, K:PT, K:EK) are supported.',
    ipsUnsupportedCurrencyError: 'Only RSD IPS bills are supported.',
    expenseCategoryAutoBadge: 'Auto',
    receiptMixedCategoriesHint: 'Multiple categories detected',
    receiptSwitchToSplitButton: 'Split by category',
    createdAddedPrefix: 'Added',
    profileNameTitle: 'Your name',
    profileNameSubtitle:
      'Shown on shopping items, tasks, and expenses you create. Leave blank to use your Google account name.',
    profileNamePlaceholder: 'e.g. Milan',
    profileNameSaveButton: 'Save name',
    profileNameSavedMessage: 'Name saved for new items.',
    profileNameSaveError: 'Could not save your name.',
    defaultShoppingListName: 'Main list',
    newListButton: 'New list',
    editListAccessibility: 'Edit list',
    listEditorNewTitle: 'New list',
    listEditorEditTitle: 'Edit list',
    listNameLabel: 'List name',
    listNamePlaceholder: 'e.g. Pharmacy, Home, Trip',
    listNameRequiredError: 'Enter a list name.',
    listColorLabel: 'List color',
    listDefaultCannotDeleteNote:
      'The main list cannot be deleted, but you can change its name and color.',
    listDeleteButton: 'Delete list',
    listDeleteConfirmTitle: 'Delete this list?',
    listDeleteConfirmEmpty: 'This list will be removed from both phones.',
    listDeleteConfirmWithItems:
      'Delete this list along with its items? This change will sync to both phones.',
    listDeleteConfirmButton: 'Confirm delete',
    moveItemAccessibility: 'Move to another list',
    moveItemTitle: 'Move to list',
    addLabelToList: 'Add to',
    googleTasksTitle: 'Voice import (Google Tasks)',
    googleTasksSubtitle:
      'Say “Hey Google” to add an item to Google Tasks and Partnerko will automatically import it into your shopping list.',
    googleTasksConnectedStatus: 'Connected for auto-import',
    googleTasksDisconnectedStatus: 'Not connected',
    googleTasksVoiceTip:
      'Tip: say “Hey Google, add Partnerko milk and eggs to my tasks” — Gemini drops it in My Tasks and Partnerko imports it.',
    googleTasksConnectButton: 'Connect Google Tasks',
    googleTasksReconnectButton: 'Reconnect Google Tasks',
    googleTasksDisconnectButton: 'Disconnect',
    googleTasksImportNowButton: 'Import now',
    googleTasksFilterModeLabel: 'Which tasks from “My Tasks” should import?',
    googleTasksFilterPrefix: 'Keyword prefix',
    googleTasksFilterAll: 'All tasks',
    googleTasksPrefixLabel: 'Trigger keywords (comma-separated)',
    googleTasksPrefixPlaceholder: 'e.g. Partnerko, kupiti, buy',
    googleTasksPrefixExample: 'Example: say “{prefix} milk and eggs”.',
    googleTasksPrefixEmptyError: 'Enter at least one keyword or switch to “All tasks”.',
    googleTasksTargetListLabel: 'Import into list',
    googleTasksSplitTitle: 'Split multi-item phrases',
    googleTasksSplitSubtitle: 'e.g. “milk, bread and eggs” becomes 3 separate items.',
    googleTasksImportedMessage: 'Imported {count} item(s).',
    googleTasksNoNewItemsMessage: 'No new items to import from Google Tasks.',
    googleTasksNoOpenTasksMessage: 'No open tasks found in Google Tasks for {email}.',
    googleTasksNoMatchDiagnosticMessage:
      'Checked {count} open task(s), none matched your keywords (e.g. "{sample}").',
    googleTasksAlreadyOnListMessage:
      'Matched items are already on your shopping list ({count} skipped) and marked completed in Google Tasks.',
    googleTasksDisconnectedMessage: 'Google Tasks voice import is turned off.',
    googleTasksLastCheckedLabel: 'Last checked:',
    googleTasksAutoImportNote:
      'Imported tasks are marked completed in Google Tasks (never deleted). Import runs automatically when you open or sync Partnerko.',
    googleTasksActionError: 'Google Tasks import failed:',
    googleTasksCompleteWarning:
      'Items were imported, but some tasks could not be marked completed in Google Tasks. Partnerko will retry next time.',
  },
} as const;
