<script lang="ts">
  import { ChevronLeft } from '@lucide/svelte';
  let {
    title,
    back,
    label,
    disabled = false,
  }: {
    title: string;
    back: () => void;
    label: string;
    disabled?: boolean;
  } = $props();
</script>

<header class="page-header">
  <button class="icon-button plain" aria-label={label} {disabled} onclick={back}
    ><ChevronLeft size={27} /></button
  >
  <h1>{title}</h1>
  <span class="header-spacer"></span>
</header>
