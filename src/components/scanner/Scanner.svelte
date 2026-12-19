<script lang="ts">
  import { onMount } from 'svelte';
  import { CameraOff, Keyboard, RefreshCw } from '@lucide/svelte';
  import type { T } from '../../i18n';
  import type { ScanResult } from '../../infrastructure/barcode/decode';
  import PageHeader from '../navigation/PageHeader.svelte';
  import { releaseCanvas } from '../../utils/images';

  let {
    t,
    back,
    manual,
    detected,
  }: {
    t: T;
    back: () => void;
    manual: () => void;
    detected: (result: ScanResult) => void;
  } = $props();
  let video: HTMLVideoElement;
  let error = $state('');
  let loading = $state(true);
  let startCamera = () => {};

  onMount(() => {
    let generation = 0;
    let disposed = false;
    let stream: MediaStream | undefined;
    let canvas: HTMLCanvasElement | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let playTimer: ReturnType<typeof setTimeout>;

    function stop() {
      generation++;
      clearTimeout(timer);
      clearTimeout(playTimer);
      stream?.getTracks().forEach((track) => track.stop());
      stream = undefined;
      if (canvas) releaseCanvas(canvas);
      canvas = undefined;
      if (video) {
        video.pause();
        video.srcObject = null;
      }
    }

    function fail(message: string) {
      stop();
      error = message;
      loading = false;
    }

    async function start() {
      stop();
      const session = generation;
      error = '';
      loading = true;
      if (!navigator.mediaDevices?.getUserMedia) {
        fail(t('cameraUnsupported'));
        return;
      }
      try {
        const acquired = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' } },
        });
        if (
          disposed ||
          generation !== session ||
          document.visibilityState === 'hidden'
        ) {
          acquired.getTracks().forEach((track) => track.stop());
          if (!disposed && generation === session) fail(t('cameraPaused'));
          return;
        }
        stream = acquired;
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        await Promise.race([
          video.play(),
          new Promise<never>((_, reject) => {
            playTimer = setTimeout(
              () => reject(new Error('Camera playback timed out')),
              12000,
            );
          }),
        ]);
        if (disposed || generation !== session) return;
        clearTimeout(playTimer);

        const { decodeFrame } =
          await import('../../infrastructure/barcode/decode');
        if (disposed || generation !== session) return;
        canvas = document.createElement('canvas');
        const capture = canvas;
        const context = capture.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('Camera frames unavailable');
        let lastFrameTime = -1;
        let lastProgress = Date.now();

        async function scanFrame() {
          if (disposed || generation !== session) return;
          const track = acquired.getVideoTracks()[0];
          if (!track || track.readyState !== 'live') {
            fail(t('cameraError'));
            return;
          }
          if (
            !track.muted &&
            video.readyState >= 2 &&
            video.videoWidth &&
            video.videoHeight &&
            video.currentTime !== lastFrameTime
          ) {
            lastFrameTime = video.currentTime;
            lastProgress = Date.now();
            const scale = Math.min(
              1,
              1280 / Math.max(video.videoWidth, video.videoHeight),
            );
            const width = Math.max(1, Math.round(video.videoWidth * scale));
            const height = Math.max(1, Math.round(video.videoHeight * scale));
            if (capture.width !== width || capture.height !== height) {
              capture.width = width;
              capture.height = height;
            }
            try {
              context!.drawImage(video, 0, 0, width, height);
              const found = await decodeFrame(
                context!.getImageData(0, 0, width, height),
              );
              if (disposed || generation !== session) return;
              if (found) {
                stop();
                detected(found);
                return;
              }
            } catch (failure) {
              if (!disposed && generation === session)
                fail(
                  t(
                    failure instanceof Error &&
                      failure.name === 'UnsupportedBarcodeError'
                      ? 'unsupportedBarcode'
                      : 'cameraError',
                  ),
                );
              return;
            }
          } else if (Date.now() - lastProgress > 8000) {
            fail(t('cameraPaused'));
            return;
          }
          timer = setTimeout(() => void scanFrame(), 200);
        }
        loading = false;
        void scanFrame();
      } catch {
        if (!disposed && generation === session) fail(t('cameraError'));
      }
    }

    startCamera = () => void start();
    function pause() {
      if (stream || loading) fail(t('cameraPaused'));
    }
    function onVisibilityChange() {
      // Permission UI can briefly hide Safari before a stream is granted.
      if (document.visibilityState === 'hidden' && stream) pause();
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', pause);
    startCamera();
    return () => {
      disposed = true;
      stop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', pause);
    };
  });
</script>

<PageHeader title={t('scanner')} {back} label={t('back')} />
<section class="inner-screen scanner-screen">
  <p>{t('scannerHint')}</p>
  <div class="scanner-view">
    <video
      bind:this={video}
      autoplay
      muted
      playsinline
      aria-label={t('scannerArea')}
    ></video>
    {#if error}
      <div class="scanner-message">
        <CameraOff size={34} />
        <p role="alert">{error}</p>
      </div>
    {:else}
      <div class="scan-frame" aria-hidden="true"><span></span></div>
      {#if loading}<p class="camera-loading" role="status">
          {t('scanning')}
        </p>{/if}
    {/if}
  </div>
  {#if error}
    <button class="button secondary full" onclick={() => startCamera()}
      ><RefreshCw size={21} />{t('retry')}</button
    >
  {/if}
  <button class="button secondary full" onclick={manual}
    ><Keyboard size={21} />{t('manualFallback')}</button
  >
</section>
