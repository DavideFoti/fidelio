<script lang="ts">
  import { onMount } from 'svelte';
  let {
    title,
    body,
    cancel,
    confirm,
    oncancel,
    onconfirm,
    danger = false,
    busy = false,
  }: {
    title: string;
    body: string;
    cancel: string;
    confirm: string;
    oncancel: () => void;
    onconfirm: () => void;
    danger?: boolean;
    busy?: boolean;
  } = $props();
  let dialog: HTMLDialogElement;
  onMount(() => {
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else if (window.confirm(title + '\n\n' + body)) onconfirm();
    else oncancel();
  });
</script>

<dialog
  bind:this={dialog}
  class="confirm-dialog"
  oncancel={(event) => {
    event.preventDefault();
    if (!busy) oncancel();
  }}
  aria-labelledby="confirm-title"
>
  <h2 id="confirm-title">{title}</h2>
  <p>{body}</p>
  <div class="dialog-actions">
    <button class="button secondary" disabled={busy} onclick={oncancel}
      >{cancel}</button
    ><button class="button" class:danger disabled={busy} onclick={onconfirm}
      >{confirm}</button
    >
  </div>
</dialog>
