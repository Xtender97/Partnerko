import {
  DateTimePicker,
  type DateTimePickerChangeEvent,
} from '@expo/ui/community/datetime-picker';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useSQLiteContext } from 'expo-sqlite';
import { SymbolView } from 'expo-symbols';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/use-theme';
import { useAppPreferences } from '@/providers/app-preferences-provider';
import { fetchFiscalReceipt } from '@/services/fiscal-receipt';
import {
  hasExpenseWithInvoiceNumber,
  type ExpenseCategory,
  type ExpenseInput,
} from '@/storage/database';
import {
  categorizeFiscalReceipt,
  categorizeIpsBill,
  EMPTY_CATEGORIZATION_INDEX,
  type CategorizationIndex,
} from '@/utils/expense-categorizer';
import {
  buildIpsBillNotes,
  buildIpsBillReference,
  IpsQrError,
  isNbsIpsQrPayload,
  parseNbsIpsQr,
  type ParsedIpsBill,
} from '@/utils/ips-qr';
import {
  CUSTOM_CATEGORY_COLORS,
  FiscalReceiptError,
  formatExpenseDateSection,
  formatQuantity,
  formatRsd,
  getAllCategories,
  getMonthKey,
  parseAmountInput,
  resolveCategory,
  roundRsdAmount,
  type ParsedFiscalReceipt,
  type ReceiptLineItem,
} from '@/utils/spending';

interface ReceiptScannerModalProps {
  visible: boolean;
  customCategories: ExpenseCategory[];
  categorizationIndex?: CategorizationIndex;
  isSaving: boolean;
  onClose: () => void;
  onImportSingle: (input: ExpenseInput) => Promise<void>;
  onImportSplit: (inputs: ExpenseInput[]) => Promise<void>;
  onCreateCategory: (input: { name: string; color: string }) => Promise<ExpenseCategory>;
}

type ImportMode = 'single' | 'split';

export function ReceiptScannerModal({
  visible,
  customCategories,
  categorizationIndex,
  isSaving,
  onClose,
  onImportSingle,
  onImportSplit,
  onCreateCategory,
}: ReceiptScannerModalProps) {
  return (
    <Modal
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible={visible}>
      {visible ? (
        <ReceiptScannerContent
          categorizationIndex={categorizationIndex}
          customCategories={customCategories}
          isSaving={isSaving}
          onClose={onClose}
          onCreateCategory={onCreateCategory}
          onImportSingle={onImportSingle}
          onImportSplit={onImportSplit}
        />
      ) : null}
    </Modal>
  );
}

function ReceiptScannerContent({
  customCategories,
  categorizationIndex,
  isSaving,
  onClose,
  onImportSingle,
  onImportSplit,
  onCreateCategory,
}: Omit<ReceiptScannerModalProps, 'visible'>) {
  const db = useSQLiteContext();
  const theme = useTheme();
  const colorScheme = useColorScheme();
  const { language, text } = useAppPreferences();
  const [permission, requestPermission] = useCameraPermissions();

  const [torchEnabled, setTorchEnabled] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ParsedFiscalReceipt | null>(null);
  const [isDuplicateInvoice, setIsDuplicateInvoice] = useState(false);

  const [ipsBill, setIpsBill] = useState<ParsedIpsBill | null>(null);
  const [ipsAmountText, setIpsAmountText] = useState('');
  const [ipsSpentAt, setIpsSpentAt] = useState(() => new Date().toISOString());
  const [ipsNotes, setIpsNotes] = useState('');
  const [ipsValidationError, setIpsValidationError] = useState<string | null>(null);
  const [showIpsDatePicker, setShowIpsDatePicker] = useState(false);
  const [duplicateIpsBillKey, setDuplicateIpsBillKey] = useState<string | null>(null);

  const [mode, setMode] = useState<ImportMode>('single');
  const [expenseTitle, setExpenseTitle] = useState('');
  const [singleCategoryId, setSingleCategoryId] = useState('groceries');
  const [itemCategories, setItemCategories] = useState<string[]>([]);
  const [autoDetectedCategoriesCount, setAutoDetectedCategoriesCount] = useState(0);
  const [isAutoSingleCategory, setIsAutoSingleCategory] = useState(false);

  const [showNewCategory, setShowNewCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryColor, setNewCategoryColor] = useState<string>(CUSTOM_CATEGORY_COLORS[0]);
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);

  const scanGuardRef = useRef(false);
  const allCategories = useMemo(
    () => getAllCategories(customCategories, language),
    [customCategories, language],
  );

  useEffect(() => {
    if (!receipt) {
      return;
    }
    let active = true;
    hasExpenseWithInvoiceNumber(db, receipt.invoiceNumber)
      .then((exists) => {
        if (active) {
          setIsDuplicateInvoice(exists);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [db, receipt]);

  const currentIpsBillKey = useMemo(() => {
    if (!ipsBill) {
      return null;
    }
    const effectiveAmount = parseAmountInput(ipsAmountText) ?? ipsBill.amount;
    if (effectiveAmount === null || effectiveAmount <= 0) {
      return null;
    }
    return buildIpsBillReference(ipsBill, getMonthKey(ipsSpentAt), effectiveAmount);
  }, [ipsAmountText, ipsBill, ipsSpentAt]);

  const isDuplicateIpsBill =
    Boolean(currentIpsBillKey) && duplicateIpsBillKey === currentIpsBillKey;

  useEffect(() => {
    if (!currentIpsBillKey) {
      return;
    }

    let active = true;
    hasExpenseWithInvoiceNumber(db, currentIpsBillKey)
      .then((exists) => {
        if (active) {
          setDuplicateIpsBillKey(exists ? currentIpsBillKey : null);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [currentIpsBillKey, db]);

  const mapReceiptError = (error: unknown): string => {
    if (error instanceof FiscalReceiptError) {
      switch (error.code) {
        case 'INVALID_QR_URL':
          return text.receiptInvalidQrError;
        case 'NETWORK_ERROR':
          return text.receiptNetworkError;
        case 'NO_LINE_ITEMS':
          return text.receiptNoItemsError;
        case 'INVALID_RECEIPT':
          return text.receiptInvalidPayloadError;
      }
    }
    return text.receiptNetworkError;
  };

  const mapIpsQrError = (error: unknown): string => {
    if (error instanceof IpsQrError) {
      switch (error.code) {
        case 'UNSUPPORTED_KIND':
          return text.ipsUnsupportedKindError;
        case 'UNSUPPORTED_CURRENCY':
          return text.ipsUnsupportedCurrencyError;
        case 'NOT_IPS_QR':
          return text.receiptInvalidQrError;
        case 'INVALID_FORMAT':
          return text.ipsInvalidQrError;
      }
    }
    return text.ipsInvalidQrError;
  };

  const handleBarcodeScanned = async (result: BarcodeScanningResult) => {
    if (scanGuardRef.current || isFetching || receipt || ipsBill) {
      return;
    }
    scanGuardRef.current = true;
    setScanError(null);

    if (isNbsIpsQrPayload(result.data)) {
      try {
        const parsedBill = parseNbsIpsQr(result.data);
        const categorized = categorizeIpsBill(
          parsedBill,
          categorizationIndex ?? EMPTY_CATEGORIZATION_INDEX,
        );
        if (Platform.OS !== 'web') {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }
        setIpsBill(parsedBill);
        setExpenseTitle(parsedBill.payeeName);
        setIpsAmountText(
          parsedBill.amount !== null
            ? Number.isInteger(parsedBill.amount)
              ? String(parsedBill.amount)
              : parsedBill.amount.toFixed(2)
            : '',
        );
        setIpsSpentAt(new Date().toISOString());
        setIpsNotes(
          buildIpsBillNotes(parsedBill, {
            reference: text.ipsReferenceLabel,
            account: text.ipsAccountLabel,
          }),
        );
        setSingleCategoryId(categorized.categoryId);
        setIsAutoSingleCategory(categorized.hasAutoMatch);
        setIpsValidationError(null);
        setShowIpsDatePicker(false);
        setMode('single');
      } catch (error) {
        if (Platform.OS !== 'web') {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        }
        setScanError(mapIpsQrError(error));
      }
      return;
    }

    setIsFetching(true);

    try {
      const parsed = await fetchFiscalReceipt(result.data);
      const categorized = categorizeFiscalReceipt(
        parsed,
        categorizationIndex ?? EMPTY_CATEGORIZATION_INDEX,
      );
      if (Platform.OS !== 'web') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
      setReceipt(parsed);
      setExpenseTitle(parsed.merchantName);
      setSingleCategoryId(categorized.overallCategoryId);
      setItemCategories(categorized.itemCategoryIds);
      setAutoDetectedCategoriesCount(categorized.distinctCategoryCount);
      setIsAutoSingleCategory(categorized.hasAutoMatch);
      setMode('single');
    } catch (error) {
      if (Platform.OS !== 'web') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
      setScanError(mapReceiptError(error));
    } finally {
      setIsFetching(false);
    }
  };

  const resetScanner = () => {
    scanGuardRef.current = false;
    setScanError(null);
    setReceipt(null);
    setIsDuplicateInvoice(false);
    setIpsBill(null);
    setIpsAmountText('');
    setIpsNotes('');
    setIpsValidationError(null);
    setShowIpsDatePicker(false);
    setDuplicateIpsBillKey(null);
    setAutoDetectedCategoriesCount(0);
    setIsAutoSingleCategory(false);
  };

  const assignAllItemsCategory = (categoryId: string) => {
    if (!receipt) {
      return;
    }
    setItemCategories(receipt.items.map(() => categoryId));
  };

  const splitGroups = useMemo(() => {
    if (!receipt) {
      return [];
    }

    const grouped = new Map<
      string,
      { categoryId: string; totalAmount: number; items: ReceiptLineItem[] }
    >();
    receipt.items.forEach((item, index) => {
      const categoryId = itemCategories[index] ?? 'groceries';
      const existing = grouped.get(categoryId);
      if (existing) {
        existing.items.push(item);
        existing.totalAmount = roundRsdAmount(existing.totalAmount + item.totalPrice);
      } else {
        grouped.set(categoryId, {
          categoryId,
          totalAmount: roundRsdAmount(item.totalPrice),
          items: [item],
        });
      }
    });

    return [...grouped.values()].map((group) => ({
      ...group,
      category: resolveCategory(group.categoryId, customCategories, language),
    }));
  }, [customCategories, itemCategories, language, receipt]);

  const handleCreateCategory = async () => {
    if (isCreatingCategory) {
      return;
    }
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      return;
    }
    setIsCreatingCategory(true);
    try {
      const created = await onCreateCategory({ name: trimmed, color: newCategoryColor });
      if (mode === 'single' || Boolean(ipsBill)) {
        setSingleCategoryId(created.id);
        setIsAutoSingleCategory(false);
      }
      setNewCategoryName('');
      setShowNewCategory(false);
    } catch (error) {
      setScanError(error instanceof Error ? error.message : text.spendingSaveError);
    } finally {
      setIsCreatingCategory(false);
    }
  };

  const handleSaveReceipt = async () => {
    if (!receipt || isSaving) {
      return;
    }

    if (mode === 'single') {
      const title = expenseTitle.trim() || receipt.merchantName;
      await onImportSingle({
        title,
        amount: receipt.totalAmount,
        categoryId: singleCategoryId,
        spentAt: receipt.spentAt,
        receiptInvoiceNumber: receipt.invoiceNumber,
        receiptMerchant: receipt.merchantName,
        receiptItems: receipt.items,
      });
      return;
    }

    const splitInputs: ExpenseInput[] = splitGroups
      .filter((group) => group.totalAmount > 0 && group.items.length > 0)
      .map((group) => ({
        title: `${receipt.merchantName} · ${group.category.name}`,
        amount: group.totalAmount,
        categoryId: group.categoryId,
        spentAt: receipt.spentAt,
        receiptInvoiceNumber: receipt.invoiceNumber,
        receiptMerchant: receipt.merchantName,
        receiptItems: group.items,
      }));

    if (splitInputs.length === 0) {
      return;
    }
    await onImportSplit(splitInputs);
  };

  const applyIpsToday = () => {
    const now = new Date();
    setIpsSpentAt(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0).toISOString());
  };

  const applyIpsYesterday = () => {
    const now = new Date();
    setIpsSpentAt(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12, 0, 0, 0).toISOString(),
    );
  };

  const handleIpsDateChange = (_event: DateTimePickerChangeEvent, selectedDate: Date) => {
    if (Platform.OS === 'android') {
      setShowIpsDatePicker(false);
    }
    const existing = new Date(Date.parse(ipsSpentAt));
    const hours = Number.isFinite(existing.getTime()) ? existing.getHours() : 12;
    const minutes = Number.isFinite(existing.getTime()) ? existing.getMinutes() : 0;
    setIpsSpentAt(
      new Date(
        selectedDate.getFullYear(),
        selectedDate.getMonth(),
        selectedDate.getDate(),
        hours,
        minutes,
        0,
        0,
      ).toISOString(),
    );
  };

  const handleSaveIpsBill = async () => {
    if (!ipsBill || isSaving) {
      return;
    }

    const parsedAmount = parseAmountInput(ipsAmountText);
    if (parsedAmount === null) {
      setIpsValidationError(text.expenseAmountRequiredError);
      return;
    }

    setIpsValidationError(null);
    const title = expenseTitle.trim() || ipsBill.payeeName;
    const ipsBillKey = buildIpsBillReference(ipsBill, getMonthKey(ipsSpentAt), parsedAmount);

    await onImportSingle({
      title,
      amount: parsedAmount,
      categoryId: singleCategoryId,
      spentAt: ipsSpentAt,
      notes: ipsNotes.trim() || null,
      receiptInvoiceNumber: ipsBillKey,
      receiptMerchant: ipsBill.payeeName,
      receiptItems: null,
    });
  };

  const dateLabels = {
    today: text.tasksDateToday,
    yesterday: text.tasksDateYesterday,
  };

  if (!receipt && !ipsBill) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <Pressable
            accessibilityRole="button"
            onPress={onClose}
            style={({ pressed }) => [styles.headerAction, pressed && styles.pressed]}>
            <Text style={[styles.headerCancelText, { color: theme.textSecondary }]}>
              {text.taskCancelButton}
            </Text>
          </Pressable>
          <Text style={[styles.headerTitle, { color: theme.text }]}>
            {text.receiptScannerTitle}
          </Text>
          <View style={styles.headerAction} />
        </View>

        {Platform.OS === 'web' ? (
          <View style={styles.centeredBox}>
            <SymbolView
              name={{ ios: 'qrcode.viewfinder', android: 'qr_code_scanner', web: 'qr_code_scanner' }}
              size={44}
              tintColor={theme.textMuted}
            />
            <Text style={[styles.permissionTitle, { color: theme.text }]}>
              {text.receiptWebUnsupported}
            </Text>
          </View>
        ) : !permission ? (
          <View style={styles.centeredBox}>
            <ActivityIndicator color={theme.primary} size="large" />
          </View>
        ) : !permission.granted ? (
          <View style={styles.centeredBox}>
            <SymbolView
              name={{ ios: 'camera', android: 'photo_camera', web: 'photo_camera' }}
              size={44}
              tintColor={theme.primary}
            />
            <Text style={[styles.permissionTitle, { color: theme.text }]}>
              {permission.canAskAgain
                ? text.receiptPermissionPrompt
                : text.receiptPermissionDenied}
            </Text>
            {permission.canAskAgain ? (
              <Pressable
                onPress={() => void requestPermission()}
                style={({ pressed }) => [
                  styles.primaryButton,
                  { backgroundColor: theme.primary },
                  pressed && styles.pressed,
                ]}>
                <Text style={[styles.primaryButtonText, { color: theme.onPrimary }]}>
                  {text.receiptPermissionButton}
                </Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={() => void Linking.openSettings()}
                style={({ pressed }) => [
                  styles.primaryButton,
                  { backgroundColor: theme.primary },
                  pressed && styles.pressed,
                ]}>
                <Text style={[styles.primaryButtonText, { color: theme.onPrimary }]}>
                  {text.receiptOpenSettingsButton}
                </Text>
              </Pressable>
            )}
          </View>
        ) : (
          <View style={styles.cameraStage}>
            <CameraView
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              enableTorch={torchEnabled}
              facing="back"
              onBarcodeScanned={isFetching || scanError ? undefined : handleBarcodeScanned}
              style={StyleSheet.absoluteFill}
            />

            <View pointerEvents="box-none" style={styles.cameraOverlay}>
              <Text style={styles.scannerSubtitle}>{text.receiptScannerSubtitle}</Text>
              <View style={styles.reticle} />

              <View style={styles.cameraControls}>
                <Pressable
                  onPress={() => setTorchEnabled((prev) => !prev)}
                  style={({ pressed }) => [
                    styles.torchButton,
                    torchEnabled && { backgroundColor: theme.primary },
                    pressed && styles.pressed,
                  ]}>
                  <SymbolView
                    name={{
                      ios: torchEnabled ? 'flashlight.on.fill' : 'flashlight.off.fill',
                      android: torchEnabled ? 'flashlight_on' : 'flashlight_off',
                      web: 'flashlight_on',
                    }}
                    size={18}
                    tintColor="#FFFFFF"
                  />
                  <Text style={styles.torchButtonText}>
                    {torchEnabled ? text.receiptTorchOn : text.receiptTorchOff}
                  </Text>
                </Pressable>
              </View>
            </View>

            {isFetching ? (
              <View style={styles.loadingOverlay}>
                <View style={[styles.statusCard, { backgroundColor: theme.surface }]}>
                  <ActivityIndicator color={theme.primary} size="large" />
                  <Text style={[styles.statusCardText, { color: theme.text }]}>
                    {text.receiptLoading}
                  </Text>
                </View>
              </View>
            ) : null}

            {scanError && !isFetching ? (
              <View style={styles.loadingOverlay}>
                <View style={[styles.statusCard, { backgroundColor: theme.surface }]}>
                  <SymbolView
                    name={{
                      ios: 'exclamationmark.triangle',
                      android: 'warning',
                      web: 'warning',
                    }}
                    size={30}
                    tintColor={theme.error}
                  />
                  <Text style={[styles.statusCardText, { color: theme.text }]}>{scanError}</Text>
                  <Pressable
                    onPress={resetScanner}
                    style={({ pressed }) => [
                      styles.primaryButton,
                      { backgroundColor: theme.primary },
                      pressed && styles.pressed,
                    ]}>
                    <Text style={[styles.primaryButtonText, { color: theme.onPrimary }]}>
                      {text.receiptScanAgainButton}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </View>
        )}
      </SafeAreaView>
    );
  }

  if (ipsBill) {
    const ipsPickerValue = (() => {
      const parsed = Date.parse(ipsSpentAt);
      return Number.isFinite(parsed) ? new Date(parsed) : new Date();
    })();

    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <Pressable
            accessibilityRole="button"
            onPress={resetScanner}
            style={({ pressed }) => [styles.headerAction, pressed && styles.pressed]}>
            <Text style={[styles.headerCancelText, { color: theme.textSecondary }]}>
              {text.receiptScanAgainButton}
            </Text>
          </Pressable>
          <Text style={[styles.headerTitle, { color: theme.text }]}>{text.ipsReviewTitle}</Text>
          <Pressable
            accessibilityRole="button"
            disabled={isSaving}
            onPress={() => void handleSaveIpsBill()}
            style={({ pressed }) => [
              styles.headerSaveButton,
              { backgroundColor: theme.primary },
              isSaving && styles.disabled,
              pressed && styles.pressed,
            ]}>
            {isSaving ? (
              <ActivityIndicator color={theme.onPrimary} size="small" />
            ) : (
              <Text style={[styles.headerSaveText, { color: theme.onPrimary }]}>
                {text.taskSaveButton}
              </Text>
            )}
          </Pressable>
        </View>

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.flex}>
          <ScrollView contentContainerStyle={styles.reviewContent} keyboardShouldPersistTaps="handled">
            {isDuplicateIpsBill ? (
              <View style={[styles.warningBanner, { backgroundColor: theme.errorSurface }]}>
                <SymbolView
                  name={{ ios: 'exclamationmark.triangle', android: 'warning', web: 'warning' }}
                  size={18}
                  tintColor={theme.error}
                />
                <Text style={[styles.warningText, { color: theme.error }]}>
                  {text.ipsDuplicateWarning}
                </Text>
              </View>
            ) : null}

            {ipsBill.amount === null && !ipsAmountText.trim() ? (
              <View
                style={[
                  styles.mixedBanner,
                  {
                    backgroundColor: theme.backgroundSelected,
                    borderColor: theme.borderStrong,
                  },
                ]}>
                <Text style={[styles.mixedBannerText, { color: theme.text }]}>
                  {text.ipsMissingAmountHint}
                </Text>
              </View>
            ) : null}

            {ipsValidationError || scanError ? (
              <View style={[styles.warningBanner, { backgroundColor: theme.errorSurface }]}>
                <Text style={[styles.warningText, { color: theme.error }]}>
                  {ipsValidationError ?? scanError}
                </Text>
              </View>
            ) : null}

            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.ipsSummaryHeader}>
                <Text style={[styles.merchantTitle, styles.flex, { color: theme.text }]}>
                  {ipsBill.payeeName}
                </Text>
                <View
                  style={[
                    styles.autoBadge,
                    {
                      backgroundColor: theme.backgroundSelected,
                      borderColor: theme.borderStrong,
                    },
                  ]}>
                  <Text style={[styles.autoBadgeText, { color: theme.primary }]}>
                    {text.ipsBadgeLabel}
                  </Text>
                </View>
              </View>
              {ipsBill.payeeAddress ? (
                <Text style={[styles.merchantMeta, { color: theme.textSecondary }]}>
                  {ipsBill.payeeAddress}
                </Text>
              ) : null}
              <Text style={[styles.invoiceMeta, { color: theme.textMuted }]}>
                {text.ipsAccountLabel}: {ipsBill.payeeAccountFormatted}
              </Text>
              {ipsBill.purpose ? (
                <Text style={[styles.merchantMeta, { color: theme.textSecondary }]}>
                  {text.ipsPurposeLabel}: {ipsBill.purpose}
                </Text>
              ) : null}
              {ipsBill.referenceNumber ? (
                <Text style={[styles.invoiceMeta, { color: theme.textMuted }]}>
                  {text.ipsReferenceLabel}: {ipsBill.referenceNumber}
                </Text>
              ) : null}
            </View>

            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>
                {text.expenseAmountLabel}
              </Text>
              <TextInput
                accessibilityLabel={text.expenseAmountLabel}
                autoFocus={ipsBill.amount === null}
                keyboardType="decimal-pad"
                onChangeText={(value) => {
                  setIpsAmountText(value);
                  if (ipsValidationError) {
                    setIpsValidationError(null);
                  }
                }}
                placeholder={text.expenseAmountPlaceholder}
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.amountInput,
                  {
                    backgroundColor: theme.background,
                    borderColor: theme.border,
                    color: theme.text,
                  },
                ]}
                value={ipsAmountText}
              />

              <Text style={[styles.sectionTitle, styles.fieldSpacing, { color: theme.text }]}>
                {text.expenseTitleLabel}
              </Text>
              <TextInput
                accessibilityLabel={text.expenseTitleLabel}
                maxLength={140}
                onChangeText={setExpenseTitle}
                placeholder={ipsBill.payeeName}
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.background,
                    borderColor: theme.border,
                    color: theme.text,
                  },
                ]}
                value={expenseTitle}
              />

              <Text style={[styles.sectionTitle, styles.fieldSpacing, { color: theme.text }]}>
                {text.expenseNotesLabel}
              </Text>
              <TextInput
                accessibilityLabel={text.expenseNotesLabel}
                maxLength={400}
                multiline
                numberOfLines={3}
                onChangeText={setIpsNotes}
                placeholder={text.expenseNotesPlaceholder}
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.notesInput,
                  {
                    backgroundColor: theme.background,
                    borderColor: theme.border,
                    color: theme.text,
                  },
                ]}
                textAlignVertical="top"
                value={ipsNotes}
              />
            </View>

            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>
                {text.expenseDateLabel}
              </Text>
              <Text style={[styles.selectedDateText, { color: theme.primary }]}>
                {formatExpenseDateSection(ipsSpentAt, language, dateLabels)}
              </Text>
              <View style={styles.chipRow}>
                <Pressable
                  onPress={applyIpsToday}
                  style={({ pressed }) => [
                    styles.presetChip,
                    { backgroundColor: theme.background, borderColor: theme.border },
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.presetChipText, { color: theme.text }]}>
                    {text.expenseTodayPreset}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={applyIpsYesterday}
                  style={({ pressed }) => [
                    styles.presetChip,
                    { backgroundColor: theme.background, borderColor: theme.border },
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.presetChipText, { color: theme.text }]}>
                    {text.expenseYesterdayPreset}
                  </Text>
                </Pressable>
                {Platform.OS !== 'web' ? (
                  <Pressable
                    onPress={() => setShowIpsDatePicker(true)}
                    style={({ pressed }) => [
                      styles.presetChip,
                      {
                        backgroundColor: showIpsDatePicker ? theme.primary : theme.background,
                        borderColor: showIpsDatePicker ? theme.primary : theme.border,
                      },
                      pressed && styles.pressed,
                    ]}>
                    <Text
                      style={[
                        styles.presetChipText,
                        { color: showIpsDatePicker ? theme.onPrimary : theme.text },
                      ]}>
                      {text.expensePickDateButton}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            {Platform.OS === 'ios' && showIpsDatePicker ? (
              <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={[styles.sectionTitle, { color: theme.text }]}>
                    {text.expenseDateLabel}
                  </Text>
                  <Pressable onPress={() => setShowIpsDatePicker(false)}>
                    <Text style={[styles.linkText, { color: theme.primary }]}>
                      {text.taskDoneButton}
                    </Text>
                  </Pressable>
                </View>
                <DateTimePicker
                  accentColor={theme.primary}
                  display="inline"
                  locale={language === 'sr' ? 'sr-Latn-RS' : 'en-US'}
                  mode="date"
                  onValueChange={handleIpsDateChange}
                  themeVariant={colorScheme === 'dark' ? 'dark' : 'light'}
                  value={ipsPickerValue}
                />
              </View>
            ) : null}

            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={styles.sectionHeaderRow}>
                <View style={styles.sectionTitleLeft}>
                  <Text style={[styles.sectionTitle, { color: theme.text }]}>
                    {text.expenseCategoryLabel}
                  </Text>
                  {isAutoSingleCategory ? (
                    <View
                      style={[
                        styles.autoBadge,
                        {
                          backgroundColor: theme.backgroundSelected,
                          borderColor: theme.borderStrong,
                        },
                      ]}>
                      <Text style={[styles.autoBadgeText, { color: theme.primary }]}>
                        {text.expenseCategoryAutoBadge}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Pressable onPress={() => setShowNewCategory((prev) => !prev)}>
                  <Text style={[styles.linkText, { color: theme.primary }]}>
                    + {text.expenseNewCategoryButton}
                  </Text>
                </Pressable>
              </View>

              <View style={styles.chipRow}>
                {allCategories.map((category) => {
                  const selected = singleCategoryId === category.id;
                  return (
                    <Pressable
                      key={category.id}
                      onPress={() => {
                        setSingleCategoryId(category.id);
                        setIsAutoSingleCategory(false);
                      }}
                      style={[
                        styles.categoryChip,
                        {
                          backgroundColor: selected ? category.color : theme.background,
                          borderColor: selected ? category.color : theme.border,
                        },
                      ]}>
                      <View
                        style={[
                          styles.categoryDot,
                          { backgroundColor: selected ? '#FFFFFF' : category.color },
                        ]}
                      />
                      <Text
                        style={[
                          styles.categoryChipText,
                          { color: selected ? '#FFFFFF' : theme.text },
                        ]}>
                        {category.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {showNewCategory ? (
                <View style={[styles.newCategoryBox, { borderTopColor: theme.border }]}>
                  <TextInput
                    accessibilityLabel={text.expenseNewCategoryPlaceholder}
                    maxLength={40}
                    onChangeText={setNewCategoryName}
                    placeholder={text.expenseNewCategoryPlaceholder}
                    placeholderTextColor={theme.textMuted}
                    style={[
                      styles.input,
                      {
                        backgroundColor: theme.background,
                        borderColor: theme.border,
                        color: theme.text,
                      },
                    ]}
                    value={newCategoryName}
                  />
                  <View style={styles.colorRow}>
                    {CUSTOM_CATEGORY_COLORS.map((swatch) => (
                      <Pressable
                        key={swatch}
                        onPress={() => setNewCategoryColor(swatch)}
                        style={[
                          styles.colorSwatch,
                          { backgroundColor: swatch },
                          newCategoryColor === swatch && { borderWidth: 3, borderColor: theme.text },
                        ]}
                      />
                    ))}
                  </View>
                  <Pressable
                    disabled={!newCategoryName.trim() || isCreatingCategory}
                    onPress={() => void handleCreateCategory()}
                    style={[
                      styles.createCategoryButton,
                      { backgroundColor: theme.primary },
                      (!newCategoryName.trim() || isCreatingCategory) && styles.disabled,
                    ]}>
                    <Text style={[styles.createCategoryButtonText, { color: theme.onPrimary }]}>
                      {text.expenseCreateCategoryButton}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>

            <Pressable
              accessibilityRole="button"
              disabled={isSaving}
              onPress={() => void handleSaveIpsBill()}
              style={({ pressed }) => [
                styles.importButton,
                { backgroundColor: theme.primary },
                isSaving && styles.disabled,
                pressed && styles.pressed,
              ]}>
              {isSaving ? (
                <ActivityIndicator color={theme.onPrimary} size="small" />
              ) : (
                <Text style={[styles.importButtonText, { color: theme.onPrimary }]}>
                  {text.ipsImportButton}
                </Text>
              )}
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>

        {Platform.OS === 'android' && showIpsDatePicker ? (
          <DateTimePicker
            accentColor={theme.primary}
            mode="date"
            negativeButton={{ label: text.taskCancelButton }}
            onDismiss={() => setShowIpsDatePicker(false)}
            onValueChange={handleIpsDateChange}
            positiveButton={{ label: text.taskDoneButton }}
            presentation="dialog"
            themeVariant={colorScheme === 'dark' ? 'dark' : 'light'}
            value={ipsPickerValue}
          />
        ) : null}
      </SafeAreaView>
    );
  }

  if (!receipt) {
    return null;
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Pressable
          accessibilityRole="button"
          onPress={resetScanner}
          style={({ pressed }) => [styles.headerAction, pressed && styles.pressed]}>
          <Text style={[styles.headerCancelText, { color: theme.textSecondary }]}>
            {text.receiptScanAgainButton}
          </Text>
        </Pressable>
        <Text style={[styles.headerTitle, { color: theme.text }]}>{text.receiptReviewTitle}</Text>
        <Pressable
          accessibilityRole="button"
          disabled={isSaving}
          onPress={() => void handleSaveReceipt()}
          style={({ pressed }) => [
            styles.headerSaveButton,
            { backgroundColor: theme.primary },
            isSaving && styles.disabled,
            pressed && styles.pressed,
          ]}>
          {isSaving ? (
            <ActivityIndicator color={theme.onPrimary} size="small" />
          ) : (
            <Text style={[styles.headerSaveText, { color: theme.onPrimary }]}>
              {text.taskSaveButton}
            </Text>
          )}
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.reviewContent} keyboardShouldPersistTaps="handled">
        {isDuplicateInvoice ? (
          <View style={[styles.warningBanner, { backgroundColor: theme.errorSurface }]}>
            <SymbolView
              name={{ ios: 'exclamationmark.triangle', android: 'warning', web: 'warning' }}
              size={18}
              tintColor={theme.error}
            />
            <Text style={[styles.warningText, { color: theme.error }]}>
              {text.receiptDuplicateWarning}
            </Text>
          </View>
        ) : null}

        {scanError ? (
          <View style={[styles.warningBanner, { backgroundColor: theme.errorSurface }]}>
            <Text style={[styles.warningText, { color: theme.error }]}>{scanError}</Text>
          </View>
        ) : null}

        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.merchantTitle, { color: theme.text }]}>{receipt.merchantName}</Text>
          {receipt.address || receipt.city ? (
            <Text style={[styles.merchantMeta, { color: theme.textSecondary }]}>
              {[receipt.address, receipt.city].filter(Boolean).join(', ')}
            </Text>
          ) : null}
          <View style={styles.summaryRow}>
            <Text style={[styles.merchantMeta, { color: theme.textSecondary }]}>
              {formatExpenseDateSection(receipt.spentAt, language, dateLabels)}
            </Text>
            <Text style={[styles.totalValue, { color: theme.primary }]}>
              {formatRsd(receipt.totalAmount, language)}
            </Text>
          </View>
          <Text style={[styles.invoiceMeta, { color: theme.textMuted }]}>
            {text.receiptInvoiceLabel}: {receipt.invoiceNumber}
          </Text>
        </View>

        <View style={[styles.modeBar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Pressable
            onPress={() => setMode('single')}
            style={[
              styles.modeButton,
              mode === 'single' && { backgroundColor: theme.primary },
            ]}>
            <Text
              style={[
                styles.modeButtonText,
                { color: mode === 'single' ? theme.onPrimary : theme.text },
              ]}>
              {text.receiptModeOneExpense}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setMode('split')}
            style={[
              styles.modeButton,
              mode === 'split' && { backgroundColor: theme.primary },
            ]}>
            <Text
              style={[
                styles.modeButtonText,
                { color: mode === 'split' ? theme.onPrimary : theme.text },
              ]}>
              {text.receiptModeSplitCategory}
            </Text>
          </Pressable>
        </View>

        {mode === 'single' && autoDetectedCategoriesCount > 1 ? (
          <View
            style={[
              styles.mixedBanner,
              {
                backgroundColor: theme.backgroundSelected,
                borderColor: theme.borderStrong,
              },
            ]}>
            <Text style={[styles.mixedBannerText, { color: theme.text }]}>
              {text.receiptMixedCategoriesHint} ({autoDetectedCategoriesCount})
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setMode('split')}
              style={({ pressed }) => [
                styles.mixedBannerButton,
                { backgroundColor: theme.primary },
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.mixedBannerButtonText, { color: theme.onPrimary }]}>
                {text.receiptSwitchToSplitButton}
              </Text>
            </Pressable>
          </View>
        ) : null}

        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleLeft}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>
                {mode === 'single' ? text.expenseCategoryLabel : text.receiptAssignAllLabel}
              </Text>
              {mode === 'single' && isAutoSingleCategory ? (
                <View
                  style={[
                    styles.autoBadge,
                    {
                      backgroundColor: theme.backgroundSelected,
                      borderColor: theme.borderStrong,
                    },
                  ]}>
                  <Text style={[styles.autoBadgeText, { color: theme.primary }]}>
                    {text.expenseCategoryAutoBadge}
                  </Text>
                </View>
              ) : null}
            </View>
            <Pressable onPress={() => setShowNewCategory((prev) => !prev)}>
              <Text style={[styles.linkText, { color: theme.primary }]}>
                + {text.expenseNewCategoryButton}
              </Text>
            </Pressable>
          </View>

          {mode === 'single' ? (
            <>
              <TextInput
                accessibilityLabel={text.expenseTitleLabel}
                maxLength={140}
                onChangeText={setExpenseTitle}
                placeholder={receipt.merchantName}
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.background,
                    borderColor: theme.border,
                    color: theme.text,
                  },
                ]}
                value={expenseTitle}
              />
              <View style={styles.chipRow}>
                {allCategories.map((category) => {
                  const selected = singleCategoryId === category.id;
                  return (
                    <Pressable
                      key={category.id}
                      onPress={() => {
                        setSingleCategoryId(category.id);
                        setIsAutoSingleCategory(false);
                      }}
                      style={[
                        styles.categoryChip,
                        {
                          backgroundColor: selected ? category.color : theme.background,
                          borderColor: selected ? category.color : theme.border,
                        },
                      ]}>
                      <View
                        style={[
                          styles.categoryDot,
                          { backgroundColor: selected ? '#FFFFFF' : category.color },
                        ]}
                      />
                      <Text
                        style={[
                          styles.categoryChipText,
                          { color: selected ? '#FFFFFF' : theme.text },
                        ]}>
                        {category.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : (
            <View style={styles.chipRow}>
              {allCategories.map((category) => (
                <Pressable
                  key={category.id}
                  onPress={() => assignAllItemsCategory(category.id)}
                  style={[
                    styles.categoryChip,
                    { backgroundColor: theme.background, borderColor: theme.border },
                  ]}>
                  <View style={[styles.categoryDot, { backgroundColor: category.color }]} />
                  <Text style={[styles.categoryChipText, { color: theme.text }]}>
                    {category.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}

          {showNewCategory ? (
            <View style={[styles.newCategoryBox, { borderTopColor: theme.border }]}>
              <TextInput
                accessibilityLabel={text.expenseNewCategoryPlaceholder}
                maxLength={40}
                onChangeText={setNewCategoryName}
                placeholder={text.expenseNewCategoryPlaceholder}
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: theme.background,
                    borderColor: theme.border,
                    color: theme.text,
                  },
                ]}
                value={newCategoryName}
              />
              <View style={styles.colorRow}>
                {CUSTOM_CATEGORY_COLORS.map((swatch) => (
                  <Pressable
                    key={swatch}
                    onPress={() => setNewCategoryColor(swatch)}
                    style={[
                      styles.colorSwatch,
                      { backgroundColor: swatch },
                      newCategoryColor === swatch && { borderWidth: 3, borderColor: theme.text },
                    ]}
                  />
                ))}
              </View>
              <Pressable
                disabled={!newCategoryName.trim() || isCreatingCategory}
                onPress={() => void handleCreateCategory()}
                style={[
                  styles.createCategoryButton,
                  { backgroundColor: theme.primary },
                  (!newCategoryName.trim() || isCreatingCategory) && styles.disabled,
                ]}>
                <Text style={[styles.createCategoryButtonText, { color: theme.onPrimary }]}>
                  {text.expenseCreateCategoryButton}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        {mode === 'split' ? (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.sectionTitle, { color: theme.text }]}>
              {text.receiptSplitSummaryTitle}
            </Text>
            {splitGroups.map((group) => (
              <View key={group.categoryId} style={styles.splitGroupRow}>
                <View style={styles.splitGroupLeft}>
                  <View style={[styles.categoryDot, { backgroundColor: group.category.color }]} />
                  <Text style={[styles.splitGroupName, { color: theme.text }]}>
                    {group.category.name} ({group.items.length})
                  </Text>
                </View>
                <Text style={[styles.splitGroupAmount, { color: theme.text }]}>
                  {formatRsd(group.totalAmount, language)}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>
            {text.receiptLineItemsTitle} ({receipt.items.length})
          </Text>
          {receipt.items.map((item, index) => {
            const assignedCategoryId = itemCategories[index] ?? 'groceries';
            return (
              <View
                key={`${index}-${item.name}`}
                style={[styles.lineItemBlock, index > 0 && { borderTopColor: theme.border, borderTopWidth: 1 }]}>
                <View style={styles.lineItemTop}>
                  <Text style={[styles.lineItemName, { color: theme.text }]}>{item.name}</Text>
                  <Text style={[styles.lineItemTotal, { color: theme.text }]}>
                    {formatRsd(item.totalPrice, language)}
                  </Text>
                </View>
                <Text style={[styles.lineItemMeta, { color: theme.textSecondary }]}>
                  {formatQuantity(item.quantity, language)} × {formatRsd(item.unitPrice, language)}
                </Text>
                {mode === 'split' ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.inlineCategoryRow}>
                    {allCategories.map((category) => {
                      const selected = assignedCategoryId === category.id;
                      return (
                        <Pressable
                          key={category.id}
                          onPress={() =>
                            setItemCategories((prev) =>
                              prev.map((current, idx) => (idx === index ? category.id : current)),
                            )
                          }
                          style={[
                            styles.miniCategoryChip,
                            {
                              backgroundColor: selected ? category.color : theme.background,
                              borderColor: selected ? category.color : theme.border,
                            },
                          ]}>
                          <Text
                            style={[
                              styles.miniCategoryChipText,
                              { color: selected ? '#FFFFFF' : theme.text },
                            ]}>
                            {category.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                ) : null}
              </View>
            );
          })}
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={isSaving}
          onPress={() => void handleSaveReceipt()}
          style={({ pressed }) => [
            styles.importButton,
            { backgroundColor: theme.primary },
            isSaving && styles.disabled,
            pressed && styles.pressed,
          ]}>
          {isSaving ? (
            <ActivityIndicator color={theme.onPrimary} size="small" />
          ) : (
            <Text style={[styles.importButtonText, { color: theme.onPrimary }]}>
              {mode === 'single' ? text.receiptImportButton : text.receiptImportSplitButton}
            </Text>
          )}
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerAction: { minWidth: 84, paddingVertical: 6 },
  headerCancelText: { fontSize: 15, fontWeight: '500' },
  headerTitle: { fontSize: 17, fontWeight: '700' },
  headerSaveButton: {
    minWidth: 76,
    minHeight: 36,
    borderRadius: 18,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSaveText: { fontSize: 15, fontWeight: '700' },
  centeredBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 16,
  },
  permissionTitle: { fontSize: 16, fontWeight: '600', textAlign: 'center', lineHeight: 22 },
  primaryButton: { borderRadius: 14, paddingHorizontal: 20, paddingVertical: 12 },
  primaryButtonText: { fontSize: 15, fontWeight: '700' },
  cameraStage: { flex: 1, position: 'relative', backgroundColor: '#000000' },
  cameraOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 32,
    paddingHorizontal: 24,
  },
  scannerSubtitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    overflow: 'hidden',
  },
  reticle: {
    width: 240,
    height: 240,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    borderRadius: 24,
    backgroundColor: 'transparent',
  },
  cameraControls: { flexDirection: 'row', justifyContent: 'center' },
  torchButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
  },
  torchButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  statusCard: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    gap: 14,
  },
  statusCardText: { fontSize: 15, fontWeight: '600', textAlign: 'center', lineHeight: 21 },
  reviewContent: { padding: 16, gap: 14, paddingBottom: 40 },
  warningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    padding: 12,
  },
  warningText: { flex: 1, fontSize: 13, fontWeight: '700', lineHeight: 18 },
  card: { borderRadius: 18, borderWidth: 1, padding: 16, gap: 10 },
  merchantTitle: { fontSize: 18, fontWeight: '800' },
  ipsSummaryHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  merchantMeta: { fontSize: 13, lineHeight: 18 },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  totalValue: { fontSize: 20, fontWeight: '800' },
  invoiceMeta: { fontSize: 12 },
  modeBar: {
    flexDirection: 'row',
    borderRadius: 16,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  modeButton: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  modeButtonText: { fontSize: 14, fontWeight: '700' },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionTitleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  autoBadge: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  autoBadgeText: { fontSize: 11, fontWeight: '700' },
  mixedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  mixedBannerText: { flex: 1, fontSize: 13, fontWeight: '600' },
  mixedBannerButton: {
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  mixedBannerButtonText: { fontSize: 12, fontWeight: '700' },
  sectionTitle: { fontSize: 14, fontWeight: '700' },
  linkText: { fontSize: 13, fontWeight: '700' },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
  },
  amountInput: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 22,
    fontWeight: '700',
  },
  notesInput: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    minHeight: 74,
  },
  fieldSpacing: { marginTop: 4 },
  selectedDateText: { fontSize: 15, fontWeight: '700' },
  presetChip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  presetChipText: { fontSize: 13, fontWeight: '600' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  categoryDot: { width: 8, height: 8, borderRadius: 4 },
  categoryChipText: { fontSize: 13, fontWeight: '600' },
  newCategoryBox: {
    marginTop: 4,
    paddingTop: 12,
    borderTopWidth: 1,
    gap: 10,
  },
  colorRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  colorSwatch: { width: 26, height: 26, borderRadius: 13 },
  createCategoryButton: {
    alignSelf: 'flex-start',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  createCategoryButtonText: { fontSize: 14, fontWeight: '700' },
  splitGroupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  splitGroupLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  splitGroupName: { fontSize: 14, fontWeight: '600' },
  splitGroupAmount: { fontSize: 14, fontWeight: '700' },
  lineItemBlock: { paddingTop: 10, paddingBottom: 4, gap: 4 },
  lineItemTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  lineItemName: { flex: 1, fontSize: 14, fontWeight: '600', lineHeight: 19 },
  lineItemTotal: { fontSize: 14, fontWeight: '700' },
  lineItemMeta: { fontSize: 12 },
  inlineCategoryRow: { gap: 6, paddingTop: 6, paddingBottom: 2 },
  miniCategoryChip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  miniCategoryChipText: { fontSize: 12, fontWeight: '600' },
  importButton: { borderRadius: 16, paddingVertical: 15, alignItems: 'center' },
  importButtonText: { fontSize: 16, fontWeight: '700' },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.45 },
});
