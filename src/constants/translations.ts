export type Language = 'sr' | 'en';

export interface Translation {
  navShopping: string;
  navTasks: string;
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
  driveSetupTitle: string;
  driveSetupStepOne: string;
  driveSetupStepTwo: string;
  driveSetupStepThree: string;
  driveSetupStepFour: string;
  driveDevelopmentBuildNote: string;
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
  taskRecurrenceWeekly: string;
  taskRecurrenceMonthly: string;
  taskRecurrenceEveryThreeMonths: string;
  taskRecurrenceCustom: string;
  taskRecurrenceEveryPrefix: string;
  taskRecurrenceWeeksUnit: string;
  taskRecurrenceMonthsUnit: string;
  taskRecurrenceDueNote: string;
  taskSaveButton: string;
  taskCancelButton: string;
  taskDeleteButton: string;
  taskDoneButton: string;
}

export const translations: Record<Language, Translation> = {
  sr: {
    navShopping: 'Lista',
    navTasks: 'Zadaci',
    navSettings: 'Podešavanja',
    brand: 'PARTNERKO',
    heroTitle: 'Šta nam treba?',
    heroSubtitle: 'Sve što vam treba, na jednoj zajedničkoj listi.',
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
    driveSetupTitle: 'Šta je potrebno za sinhronizaciju',
    driveSetupStepOne:
      'Napraviti Google Cloud projekat i uključiti Drive API i Google Picker API za Android.',
    driveSetupStepTwo: 'Podesiti OAuth klijente za Android, iOS i veb aplikaciju.',
    driveSetupStepThree:
      'Dodati javne ID-jeve u EAS i .env.local, pa napraviti razvojnu verziju u oblaku.',
    driveSetupStepFour:
      'Povezati fajl, pozvati partnerov nalog i proveriti sinhronizaciju na oba telefona.',
    driveDevelopmentBuildNote:
      'Google prijava zahteva razvojnu verziju aplikacije i ne radi u Expo Go.',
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
    taskRecurrenceWeekly: 'Nedeljno',
    taskRecurrenceMonthly: 'Mesečno',
    taskRecurrenceEveryThreeMonths: 'Na 3 meseca',
    taskRecurrenceCustom: 'Prilagođeno',
    taskRecurrenceEveryPrefix: 'Svakih',
    taskRecurrenceWeeksUnit: 'Nedelja',
    taskRecurrenceMonthsUnit: 'Meseci',
    taskRecurrenceDueNote:
      'Kada označiš ponavljajući zadatak kao završen, rok i podsetnik se automatski pomeraju na sledeći termin.',
    taskSaveButton: 'Sačuvaj',
    taskCancelButton: 'Otkaži',
    taskDeleteButton: 'Obriši zadatak',
    taskDoneButton: 'Gotovo',
  },
  en: {
    navShopping: 'List',
    navTasks: 'Tasks',
    navSettings: 'Settings',
    brand: 'PARTNERKO',
    heroTitle: 'What do we need?',
    heroSubtitle: 'Everything you need, on one shared list.',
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
    driveSetupTitle: 'What is needed for sync',
    driveSetupStepOne:
      'Create a Google Cloud project and enable the Drive API and Google Picker API for Android.',
    driveSetupStepTwo: 'Configure OAuth clients for Android, iOS, and web.',
    driveSetupStepThree:
      'Add public client IDs to EAS and .env.local, then build the development app in the cloud.',
    driveSetupStepFour:
      'Connect the file, invite your partner’s account, and verify sync on both phones.',
    driveDevelopmentBuildNote:
      'Google sign-in requires a development build and does not work in Expo Go.',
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
    taskRecurrenceWeekly: 'Weekly',
    taskRecurrenceMonthly: 'Monthly',
    taskRecurrenceEveryThreeMonths: 'Every 3 months',
    taskRecurrenceCustom: 'Custom',
    taskRecurrenceEveryPrefix: 'Every',
    taskRecurrenceWeeksUnit: 'Weeks',
    taskRecurrenceMonthsUnit: 'Months',
    taskRecurrenceDueNote:
      'When you complete a recurring task, its due date and reminder advance automatically to the next occurrence.',
    taskSaveButton: 'Save',
    taskCancelButton: 'Cancel',
    taskDeleteButton: 'Delete task',
    taskDoneButton: 'Done',
  },
} as const;
