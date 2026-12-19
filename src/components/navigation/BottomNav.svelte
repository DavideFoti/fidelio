<script lang="ts">
  import { Wallet, Settings2 } from '@lucide/svelte';
  import type { T } from '../../i18n';
  let {
    active,
    t,
    navigate,
    disabled = false,
  }: {
    active: 'wallet' | 'settings';
    disabled?: boolean;
    t: T;
    navigate: (page: 'wallet' | 'settings') => void;
  } = $props();
</script>

<nav class="bottom-nav" aria-label="Fidelio">
  <button
    {disabled}
    class:active={active === 'wallet'}
    aria-current={active === 'wallet' ? 'page' : undefined}
    onclick={() => navigate('wallet')}
    ><Wallet size={23} strokeWidth={2} /><span>{t('wallet')}</span></button
  >
  <button
    {disabled}
    class:active={active === 'settings'}
    aria-current={active === 'settings' ? 'page' : undefined}
    onclick={() => navigate('settings')}
    ><Settings2 size={23} strokeWidth={2} /><span>{t('settings')}</span></button
  >
</nav>
