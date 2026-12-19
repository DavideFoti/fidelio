<script lang="ts">
  import {
    Download,
    Upload,
    Smartphone,
    ShieldCheck,
    Trash2,
    CheckCircle2,
    CircleDashed,
    ChevronRight,
    RefreshCw,
  } from '@lucide/svelte';
  import type { Preferences } from '../../domain/models/preferences';
  import { onMount } from 'svelte';
  import {
    WalletConflictError,
    type WalletData,
    type WalletSnapshot,
  } from '../../domain/repositories/wallet';
  import type { T } from '../../i18n';
  import { MAX_BACKUP_BYTES } from '../../domain/models/card';
  import {
    parseBackup,
    combineBackups,
    type ParsedBackup,
    type PreparedBackup,
  } from '../backup/backup';
  import { loadImage, readText } from '../../utils/images';
  import {
    persistenceStatus,
    requestPersistence,
    type PersistenceStatus,
  } from '../../utils/storage';
  import { pwa, refreshStatus } from '../../infrastructure/pwa/status.svelte';
  import Confirm from '../../components/ui/Confirm.svelte';
  let {
    preferences,
    snapshot,
    t,
    change,
    exportFile,
    restore,
    clear,
    update,
    setBusy,
  }: {
    preferences: Preferences;
    snapshot?: WalletSnapshot;
    t: T;
    change: (value: Partial<Preferences>) => void;
    exportFile: () => Promise<PreparedBackup[]>;
    restore: (
      data: WalletData,
      replace: boolean,
      expected?: WalletSnapshot,
    ) => Promise<void>;
    clear: (expected: WalletSnapshot) => Promise<void>;
    update: () => void;
    setBusy: (busy: boolean) => void;
  } = $props();
  let input: HTMLInputElement;
  let backup = $state.raw<ParsedBackup>();
  let files = $state.raw<PreparedBackup[]>([]);
  let expected = $state.raw<WalletSnapshot>();
  let persistence = $state<PersistenceStatus>('unknown');
  let persistenceBusy = $state(false);
  let confirmation = $state<'replace' | 'clear' | null>(null);
  let error = $state(''),
    busy = $state(false);
  $effect(() => {
    setBusy(busy || !!backup || !!confirmation);
    return () => setBusy(false);
  });
  function releaseFiles() {
    for (const file of files)
      setTimeout(() => URL.revokeObjectURL(file.url), 30_000);
    files = [];
  }
  onMount(() => {
    void persistenceStatus().then((status) => (persistence = status));
    return releaseFiles;
  });
  async function protectStorage() {
    persistenceBusy = true;
    try {
      persistence = await requestPersistence();
    } finally {
      persistenceBusy = false;
    }
  }
  async function exportData() {
    if (busy) return;
    busy = true;
    error = '';
    releaseFiles();
    try {
      files = await exportFile();
    } catch {
      error = t('backupExportError');
    } finally {
      busy = false;
    }
  }
  function askConfirmation(action: 'replace' | 'clear') {
    if (!snapshot) {
      error = t('storageRefreshError');
      return;
    }
    expected = snapshot;
    confirmation = action;
  }
  async function importFiles(selected: File[]) {
    if (busy) return;
    backup = undefined;
    confirmation = null;
    expected = undefined;
    busy = true;
    error = '';
    try {
      const backups: ParsedBackup[] = [];
      for (const file of selected) {
        if (file.size > MAX_BACKUP_BYTES) throw new Error();
        const parsed = parseBackup(await readText(file));
        for (const entry of parsed.images) await loadImage(entry.data);
        backups.push(parsed);
      }
      backup = combineBackups(backups);
    } catch (failure) {
      error = t(
        failure instanceof Error && failure.message === 'backupMissingParts'
          ? 'backupMissingParts'
          : 'invalidBackup',
      );
    } finally {
      busy = false;
    }
  }
  async function apply(replace: boolean) {
    if (!backup || busy || (replace && backup.part)) return;
    busy = true;
    error = '';
    try {
      await restore(backup, replace, expected);
      backup = undefined;
      releaseFiles();
    } catch (failure) {
      error = t(
        failure instanceof WalletConflictError ? 'walletConflict' : 'saveError',
      );
    } finally {
      busy = false;
      confirmation = null;
      expected = undefined;
    }
  }
  async function deleteData() {
    if (busy || !expected) return;
    busy = true;
    try {
      await clear(expected);
      backup = undefined;
      releaseFiles();
    } catch (failure) {
      error = t(
        failure instanceof WalletConflictError ? 'walletConflict' : 'saveError',
      );
    } finally {
      busy = false;
      confirmation = null;
      expected = undefined;
    }
  }
</script>

<section class="settings-screen">
  <header class="settings-header">
    <h1>{t('settings')}</h1>
    <p>Fidelio</p>
  </header>
  <h2 class="section-heading">{t('appearance')}</h2>
  <div class="settings-group">
    <label class="setting-row"
      ><span>{t('theme')}</span><select
        disabled={busy || !!confirmation || !!backup}
        value={preferences.theme}
        onchange={(e) =>
          change({ theme: e.currentTarget.value as Preferences['theme'] })}
        ><option value="auto">{t('auto')}</option><option value="light"
          >{t('light')}</option
        ><option value="dark">{t('dark')}</option></select
      ></label
    >
    <label class="setting-row"
      ><span>{t('layout')}</span><select
        disabled={busy || !!confirmation || !!backup}
        value={preferences.layout}
        onchange={(e) =>
          change({ layout: e.currentTarget.value as Preferences['layout'] })}
        ><option value="grid">{t('grid')}</option><option value="list"
          >{t('list')}</option
        ></select
      ></label
    >
    <label class="setting-row"
      ><span>{t('sort')}</span><select
        disabled={busy || !!confirmation || !!backup}
        value={preferences.sort}
        onchange={(e) =>
          change({ sort: e.currentTarget.value as Preferences['sort'] })}
        ><option value="used">{t('used')}</option><option value="created"
          >{t('created')}</option
        ><option value="name">{t('name')}</option></select
      ></label
    >
    <label class="setting-row"
      ><span>{t('language')}</span><select
        disabled={busy || !!confirmation || !!backup}
        value={preferences.language}
        onchange={(e) =>
          change({
            language: e.currentTarget.value as Preferences['language'],
          })}
        ><option value="en">English</option><option value="it">Italiano</option
        ></select
      ></label
    >
  </div>
  <h2 class="section-heading">{t('backup')}</h2>
  <div class="settings-group">
    <button class="setting-row" onclick={exportData} disabled={busy}
      ><Download size={20} /><span>{t('export')}</span><ChevronRight
        size={17}
      /></button
    ><button class="setting-row" onclick={() => input.click()} disabled={busy}
      ><Upload size={20} /><span>{t('import')}</span><ChevronRight
        size={17}
      /></button
    >
  </div>
  <p class="settings-note">{t('backupHelp')}</p>
  {#if files.length}
    <div class="restore-panel">
      <h3>{t('backupReady')}</h3>
      {#if files.some((file) => file.omittedImages)}<p role="alert">
          {t('omittedImages')}
        </p>{/if}
      {#if files.some((file) => file.stale)}<p role="alert">
          {t('staleBackup')}
        </p>{/if}
      {#if files.length > 1}<p>{t('multipartBackup')}</p>{/if}
      {#each files as file, index (file.url)}
        <a
          class="button secondary full"
          href={file.url}
          download={file.filename}
          >{t('downloadBackup')}{files.length > 1
            ? ` ${index + 1}/${files.length}`
            : ''}</a
        >
      {/each}
      <button class="text-button" onclick={releaseFiles}>{t('close')}</button>
    </div>
  {/if}
  <div class="settings-group">
    <div class="setting-row">
      <span>{t('storagePersistence')}</span><span class="value-text"
        >{t(
          persistence === 'persistent'
            ? 'storagePersistent'
            : persistence === 'bestEffort'
              ? 'storageBestEffort'
              : 'storageUnknown',
        )}</span
      >
    </div>
    {#if persistence !== 'persistent'}<button
        class="setting-row"
        disabled={persistenceBusy || busy}
        onclick={protectStorage}
        ><ShieldCheck size={20} /><span>{t('protectStorage')}</span
        ><ChevronRight size={17} /></button
      >{/if}
  </div>
  <input
    type="file"
    accept="application/json,.json"
    multiple
    class="sr-only"
    tabindex="-1"
    bind:this={input}
    aria-label={t('import')}
    onchange={(e) => {
      const selected = Array.from(e.currentTarget.files ?? []);
      if (selected.length) void importFiles(selected);
      e.currentTarget.value = '';
    }}
  />
  {#if error}<p class="error-text" role="alert">{error}</p>{/if}
  {#if backup}<div class="restore-panel">
      <h3>{t('importTitle')}</h3>
      <p>
        {backup.cards.length}
        {t(backup.cards.length === 1 ? 'card' : 'cards')}. {t('importHelp')}
        {#if backup.part}<br />{t('backupPart')}
          {backup.part.index}/{backup.part.total}. {t('multipartBackup')}{/if}
      </p>
      <button
        class="button primary full"
        disabled={busy}
        onclick={() => apply(false)}>{t('merge')}</button
      ><button
        class="button secondary full"
        disabled={busy || !!backup.part}
        onclick={() => askConfirmation('replace')}>{t('replace')}</button
      ><button
        class="text-button"
        disabled={busy}
        onclick={() => (backup = undefined)}>{t('cancel')}</button
      >
    </div>{/if}
  <h2 class="section-heading">{t('about')}</h2>
  <div class="settings-group">
    <div class="setting-row">
      <span>{t('version')}</span><span class="value-text"
        >{__APP_VERSION__}</span
      >
    </div>
    <div class="setting-row">
      <span>{t('offline')}</span><span
        class="status-pill"
        class:ready={pwa.offlineReady}
        >{#if pwa.offlineReady}<CheckCircle2 size={15} />{:else}<CircleDashed
            size={15}
          />{/if}{t(
          pwa.offlineReady
            ? 'ready'
            : pwa.offlineIncomplete
              ? 'offlineRepair'
              : pwa.offlineUnavailable
                ? 'offlineUnavailable'
                : 'notReady',
        )}</span
      >
    </div>
    {#if pwa.offlineIncomplete}<button
        class="setting-row"
        onclick={() => refreshStatus()}
        ><RefreshCw size={20} /><span>{t('retry')}</span><ChevronRight
          size={17}
        /></button
      >{/if}
    {#if pwa.updateAvailable}<button
        class="setting-row"
        disabled={busy || pwa.updating || !!backup}
        onclick={update}
        ><RefreshCw size={20} /><span>{t('updateNow')}</span><ChevronRight
          size={17}
        /></button
      >{/if}
  </div>
  <div class="info-panel">
    <Smartphone size={22} />
    <div>
      <h3>{t('install')}</h3>
      <p>{t('installHelp')}</p>
    </div>
  </div>
  <div class="info-panel">
    <ShieldCheck size={22} />
    <div>
      <h3>{t('privacy')}</h3>
      <p>{t('privacyHelp')}</p>
    </div>
  </div>
  <h2 class="section-heading">{t('danger')}</h2>
  <div class="settings-group">
    <button
      class="setting-row destructive"
      disabled={busy}
      onclick={() => askConfirmation('clear')}
      ><Trash2 size={20} /><span>{t('deleteAll')}</span><ChevronRight
        size={17}
      /></button
    >
  </div>
</section>
{#if confirmation === 'replace'}<Confirm
    title={t('replaceConfirm')}
    body={t('replaceBody')}
    cancel={t('cancel')}
    confirm={t('replace')}
    danger
    oncancel={() => {
      confirmation = null;
      expected = undefined;
    }}
    onconfirm={() => apply(true)}
    {busy}
  />{:else if confirmation === 'clear'}<Confirm
    title={t('deleteAllTitle')}
    body={t('deleteAllBody')}
    cancel={t('cancel')}
    confirm={t('confirmDelete')}
    danger
    oncancel={() => {
      confirmation = null;
      expected = undefined;
    }}
    onconfirm={deleteData}
    {busy}
  />{/if}
