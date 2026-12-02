<script lang="ts">
  type Tone = 'success' | 'error' | 'info';
  let { duration = 4000 }: { duration?: number } = $props();
  let message = $state('');
  let tone = $state<Tone>('info');
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Shows a transient status message that clears itself after `duration` ms. */
  export function show(next: string, nextTone: Tone = 'success') {
    clearTimeout(timer);
    message = next;
    tone = nextTone;
    timer = setTimeout(() => (message = ''), duration);
  }
</script>

<p class="toast {tone}" role="status" aria-live="polite">{message}</p>
