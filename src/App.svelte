<script lang="ts">
  import { onMount } from 'svelte';
  import {
    CheckCircle2,
    AlertCircle,
    X,
    RefreshCw,
    Wallet as WalletIcon,
  } from '@lucide/svelte';
  import type { Card, MerchantImage } from './domain/models/card';
  import { defaultColor, MAX_SCAN_IMAGE_BYTES } from './domain/models/card';
  import type { Merchant } from './domain/models/merchants';
  import { defaults, type Preferences } from './domain/models/preferences';
  import {
    repository,
    WalletConflictError,
    type WalletData,
    type WalletSnapshot,
  } from './domain/repositories/wallet';
  import { translator, type Key } from './i18n';
  import type { ScanResult } from './infrastructure/barcode/decode';
  import { checkImageFile } from './utils/images';
  import { createId } from './utils/id';
  import { pwa, applyUpdate } from './infrastructure/pwa/status.svelte';
  import { prepareBackup } from './features/backup/backup';
  import Wallet from './features/wallet/Wallet.svelte';
  import Settings from './features/settings/Settings.svelte';
  import BottomNav from './components/navigation/BottomNav.svelte';
  import AddMethod from './features/card-editor/AddMethod.svelte';
  import MerchantPicker from './features/card-editor/MerchantPicker.svelte';
  import Scanner from './components/scanner/Scanner.svelte';
  import CardEditor from './features/card-editor/CardEditor.svelte';
  import CardDetail from './components/cards/CardDetail.svelte';
  type Screen =
    | 'wallet'
    | 'settings'
    | 'method'
    | 'scanner'
    | 'merchant'
    | 'editor'
    | 'detail';
  let screen = $state<Screen>('wallet');
  const systemTheme = matchMedia('(prefers-color-scheme: dark)');
  let systemDark = $state(systemTheme.matches);
  let cards = $state<Card[]>([]),
    images = $state<MerchantImage[]>([]),
    preferences = $state<Preferences>(defaults());
  let snapshot = $state.raw<WalletSnapshot>();
  let versionChanged = $state(false);
  let storageBlocked = $state(false);
  let pendingWrites = $state(0);
  let updateRequested = $state(false);
  let ready = $state(false),
    loadError = $state(false),
    methodError = $state(''),
    photoBusy = $state(false),
    settingsBusy = $state(false);
  let selectedId = $state<string>(),
    initial = $state<Card>(),
    scan = $state<ScanResult>(),
    editing = $state(false);
  let toast = $state<Key | ''>(''),
    offlineShown = $state(false);
  let toastTimer: ReturnType<typeof setTimeout>;
  let t = $derived(translator(preferences.language));
  let selected = $derived(cards.find((card) => card.id === selectedId));
  let updateSafe = $derived(
    (screen === 'wallet' || screen === 'settings') &&
      !settingsBusy &&
      !photoBusy &&
      !pendingWrites &&
      !loadError &&
      !versionChanged,
  );
  function notify(message: Key) {
    toast = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = ''), 3500);
  }
  let loadSequence = 0;
  let preferenceWrites = Promise.resolve();
  let pendingPreferences = 0;
  let photoRequest = 0;
  function notifyError(error: unknown) {
    notify(
      error instanceof WalletConflictError ? 'walletConflict' : 'saveError',
    );
  }
  function ensureWritable() {
    if (versionChanged || loadError) throw new Error('Storage unavailable');
  }

  async function reload() {
    if (versionChanged) return;
    const sequence = ++loadSequence;
    const timeout = setTimeout(() => {
      if (sequence === loadSequence) loadError = true;
    }, 15000);
    try {
      const data = await repository.load();
      if (sequence !== loadSequence || versionChanged) return;
      snapshot = data;
      cards = data.cards;
      images = data.images;
      if (!pendingPreferences) preferences = data.preferences;
      ready = true;
      loadError = false;
      storageBlocked = false;
      if (
        screen === 'detail' &&
        !cards.some((card) => card.id === selectedId)
      ) {
        navigate('wallet');
        notify('walletConflict');
      }
    } catch {
      if (sequence === loadSequence) loadError = true;
    } finally {
      clearTimeout(timeout);
    }
  }

  function load() {
    return reload();
  }

  onMount(() => {
    void reload().then(() => {
      if (ready)
        void repository.recordLaunch(__APP_VERSION__).catch(() => undefined);
    });
    const unsubscribe = repository.observeChanges(
      () => void reload(),
      () => {
        void reload();
      },
    );
    const stopBlockedWatch = repository.onBlocked(() => {
      storageBlocked = true;
      loadError = true;
    });
    const stopVersionWatch = repository.onVersionChange(() => {
      versionChanged = true;
      ++loadSequence;
    });
    const refreshVisible = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    document.addEventListener('visibilitychange', refreshVisible);
    window.addEventListener('pageshow', refreshVisible);
    const themeChanged = (event: MediaQueryListEvent) =>
      (systemDark = event.matches);
    if (systemTheme.addEventListener)
      systemTheme.addEventListener('change', themeChanged);
    else systemTheme.addListener(themeChanged);
    return () => {
      unsubscribe();
      stopVersionWatch();
      stopBlockedWatch();
      clearTimeout(toastTimer);
      document.removeEventListener('visibilitychange', refreshVisible);
      window.removeEventListener('pageshow', refreshVisible);
      if (systemTheme.removeEventListener)
        systemTheme.removeEventListener('change', themeChanged);
      else systemTheme.removeListener(themeChanged);
    };
  });
  $effect(() => {
    document.documentElement.lang = preferences.language;
    document.documentElement.dataset.theme = preferences.theme;
    document
      .querySelector('meta[name=theme-color]')
      ?.setAttribute(
        'content',
        preferences.theme === 'dark' ||
          (preferences.theme === 'auto' && systemDark)
          ? '#090c0a'
          : '#f7f7f4',
      );
  });
  $effect(() => {
    if (pwa.offlineReady && ready && !offlineShown) {
      offlineShown = true;
      try {
        if (!localStorage.getItem('fidelio-offline-notified')) {
          notify('offlineToast');
          localStorage.setItem('fidelio-offline-notified', '1');
        }
      } catch {
        notify('offlineToast');
      }
    }
  });
  function navigate(page: Screen) {
    if (screen === 'method' && page !== 'method') {
      ++photoRequest;
      photoBusy = false;
    }
    screen =
      page === 'detail' && !cards.some((card) => card.id === selectedId)
        ? 'wallet'
        : page;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
  function change(value: Partial<Preferences>) {
    if (versionChanged || loadError || updateRequested || settingsBusy) {
      notify('storageRefreshError');
      return;
    }
    preferences = { ...preferences, ...value };
    pendingPreferences++;
    pendingWrites++;
    preferenceWrites = preferenceWrites.then(async () => {
      try {
        ensureWritable();
        await repository.setPreferences(value);
      } catch (error) {
        notifyError(error);
      } finally {
        pendingPreferences--;
        pendingWrites--;
        await reload();
      }
    });
  }
  function add() {
    if (loadError || versionChanged) {
      notify('storageRefreshError');
      return;
    }
    scan = undefined;
    methodError = '';
    navigate('method');
  }
  function manual() {
    scan = undefined;
    navigate('merchant');
  }
  function detected(result: ScanResult) {
    scan = result;
    navigate('merchant');
  }
  async function photo(file: File) {
    const request = ++photoRequest;
    photoBusy = true;
    methodError = '';
    try {
      const type = await checkImageFile(file, MAX_SCAN_IMAGE_BYTES);
      const { decodeImage } = await import('./infrastructure/barcode/decode');
      const result = await decodeImage(
        file.type ? file : new File([file], file.name, { type }),
      );
      if (request === photoRequest && screen === 'method') detected(result);
    } catch (error) {
      if (request !== photoRequest) return;
      methodError = t(
        error instanceof Error && error.message === 'imageInvalid'
          ? 'scanImageInvalid'
          : error instanceof Error && error.name === 'UnsupportedBarcodeError'
            ? 'unsupportedBarcode'
            : 'imageError',
      );
    } finally {
      if (request === photoRequest) photoBusy = false;
    }
  }
  function choose(merchant?: Merchant) {
    editing = false;
    initial = {
      id: createId(),
      name: merchant?.name ?? '',
      color: merchant?.color ?? defaultColor,
      barcode: scan?.value ?? '',
      format: scan?.format ?? 'CODE128',
      favorite: false,
      notes: '',
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
    };
    navigate('editor');
  }
  async function save(card: Card, image?: MerchantImage) {
    ensureWritable();
    const expected = editing ? initial : undefined;
    pendingWrites++;
    try {
      await repository.save(card, image, expected);
      notify('saved');
      selectedId = card.id;
      // A committed save must not be reported as a failed write if refreshing the UI fails.
      await reload();
      navigate(editing ? 'detail' : 'wallet');
      if (loadError) notify('storageRefreshError');
    } finally {
      pendingWrites--;
    }
  }
  async function open(card: Card) {
    selectedId = card.id;
    navigate('detail');
    if (versionChanged || loadError) return;
    pendingWrites++;
    try {
      await repository.patch(card.id, { lastUsedAt: new Date().toISOString() });
      await reload();
    } catch (error) {
      notifyError(error);
    } finally {
      pendingWrites--;
    }
  }
  async function toggleFavorite() {
    if (!selected || pendingWrites) return;
    const id = selected.id;
    pendingWrites++;
    try {
      ensureWritable();
      await repository.toggleFavorite(id);
      await reload();
    } catch (error) {
      notifyError(error);
    } finally {
      pendingWrites--;
    }
  }
  function edit() {
    if (!selected || loadError || versionChanged || pendingWrites) return;
    editing = true;
    initial = { ...selected };
    navigate('editor');
  }
  async function remove(expected: Card) {
    if (pendingWrites) return;
    pendingWrites++;
    try {
      ensureWritable();
      await repository.remove(expected.id, expected);
      await reload();
      navigate('wallet');
      notify('deleted');
    } catch (error) {
      notifyError(error);
      await reload();
    } finally {
      pendingWrites--;
    }
  }
  async function restore(
    data: WalletData,
    replace: boolean,
    expected?: WalletSnapshot,
  ) {
    await preferenceWrites;
    ensureWritable();
    pendingWrites++;
    try {
      await repository.restore(data, replace, expected);
      await reload();
      notify(loadError ? 'storageRefreshError' : 'imported');
    } finally {
      pendingWrites--;
    }
  }
  async function clear(expected: WalletSnapshot) {
    await preferenceWrites;
    ensureWritable();
    pendingWrites++;
    try {
      await repository.clear(expected);
      try {
        localStorage.removeItem('fidelio-offline-notified');
      } catch {
        /* Optional browser storage. */
      }
      await reload();
      notify(loadError ? 'storageRefreshError' : 'cleared');
    } finally {
      pendingWrites--;
    }
  }
  async function exportFile() {
    await preferenceWrites;
    // If storage is temporarily unavailable, still permit recovery using the last displayed snapshot.
    let data: WalletSnapshot | undefined;
    let stale = versionChanged || loadError;
    if (!stale) {
      try {
        data = await repository.load();
      } catch {
        stale = true;
      }
    }
    data ??= snapshot;
    if (!data) throw new Error('No wallet available');
    return prepareBackup(data, stale);
  }
  async function update() {
    if (updateRequested || !updateSafe) return;
    updateRequested = true;
    try {
      await preferenceWrites;
      if (updateSafe) await applyUpdate();
    } catch {
      notify('updateError');
    } finally {
      updateRequested = false;
    }
  }
</script>

<div
  class="app-shell"
  class:with-nav={screen === 'wallet' || screen === 'settings'}
>
  <main id="main-content" inert={pwa.updating || updateRequested}>
    {#if ready && (loadError || versionChanged)}
      <aside class="restore-panel" role="alert">
        <p>
          {t(
            versionChanged
              ? 'reloadRequired'
              : storageBlocked
                ? 'storageBlocked'
                : 'storageRefreshError',
          )}
        </p>
        <button
          class="button secondary"
          onclick={() => (versionChanged ? window.location.reload() : load())}
          >{t(versionChanged ? 'reloadApp' : 'retry')}</button
        >
      </aside>
    {/if}
    {#if !ready}<div class="loading-screen">
        <span class="brand-icon"><WalletIcon size={28} /></span>
        <p role="status">
          {t(
            storageBlocked
              ? 'storageBlocked'
              : loadError
                ? 'loadError'
                : 'loading',
          )}
        </p>
        {#if loadError}<button class="button primary" onclick={load}
            >{t('retry')}</button
          >{/if}
      </div>
    {:else if screen === 'wallet'}<Wallet
        {cards}
        {images}
        {preferences}
        {t}
        {add}
        {open}
        {change}
      />
    {:else if screen === 'settings'}<Settings
        {preferences}
        {snapshot}
        {t}
        {change}
        {exportFile}
        {restore}
        {clear}
        {update}
        setBusy={(busy) => (settingsBusy = busy)}
      />
    {:else if screen === 'method'}<AddMethod
        {t}
        back={() => navigate('wallet')}
        scan={() => navigate('scanner')}
        {manual}
        {photo}
        error={methodError}
        busy={photoBusy}
      />
    {:else if screen === 'scanner'}<Scanner
        {t}
        back={() => navigate('method')}
        {manual}
        {detected}
      />
    {:else if screen === 'merchant'}<MerchantPicker
        {t}
        back={() => navigate('method')}
        {choose}
      />
    {:else if screen === 'editor' && initial}<CardEditor
        {initial}
        initialImage={images.find((image) => image.id === initial?.imageId)
          ?.data}
        {editing}
        {t}
        back={() => navigate(editing ? 'detail' : 'merchant')}
        {save}
      />
    {:else if screen === 'detail' && selected}<CardDetail
        card={selected}
        image={images.find((image) => image.id === selected?.imageId)?.data}
        {t}
        back={() => navigate('wallet')}
        busy={!!pendingWrites}
        favorite={toggleFavorite}
        {edit}
        {remove}
      />{/if}
  </main>
  {#if ready && (screen === 'wallet' || screen === 'settings')}<BottomNav
      disabled={pwa.updating ||
        updateRequested ||
        settingsBusy ||
        !!pendingWrites}
      active={screen}
      {t}
      navigate={(page) => navigate(page)}
    />{/if}
  {#if pwa.updating}<div class="updating-overlay" role="status">
      <RefreshCw size={24} /><span>{t('updating')}</span>
    </div>{/if}
  {#if pwa.updateAvailable && !pwa.dismissed && updateSafe && ready}<aside
      class="update-notice"
      role="status"
    >
      <RefreshCw size={22} />
      <div>
        <strong>{t('updateTitle')}</strong>
        <p>{t('updateText')}</p>
        <div class="notice-actions">
          <button
            class="button primary"
            disabled={pwa.updating}
            onclick={update}>{t('updateNow')}</button
          ><button class="text-button" onclick={() => (pwa.dismissed = true)}
            >{t('updateLater')}</button
          >
        </div>
      </div>
    </aside>{/if}
  {#if toast && (screen === 'wallet' || screen === 'settings' || toast === 'saveError' || toast === 'walletConflict' || toast === 'storageRefreshError')}<div
      class="toast"
      role="status"
    >
      {#if toast === 'saveError' || toast === 'updateError' || toast === 'walletConflict' || toast === 'storageRefreshError'}<AlertCircle
          size={20}
        />{:else}<CheckCircle2 size={20} />{/if}<span>{t(toast)}</span><button
        aria-label={t('closeNotice')}
        onclick={() => (toast = '')}><X size={20} /></button
      >
    </div>{/if}
</div>
