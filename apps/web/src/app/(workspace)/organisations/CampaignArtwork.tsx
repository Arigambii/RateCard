'use client';

/* eslint-disable @next/next/no-img-element */

import {
  useEffect,
  useRef,
  useState,
} from 'react';

import { supabase } from '../../../lib/supabase';

import {
  captureOrganisationSession,
} from '../../../lib/organisations';

import {
  assertMutationSession,
} from '../../../lib/sessionMutation';

import {
  CAMPAIGN_IMAGE_ACCEPT,
  getCampaignArtwork,
  validateCampaignImage,
  type CampaignMedia,
} from '../../../lib/campaignMedia';

import styles from './artwork.module.css';

type Props = {
  organisationId: string;
  campaignId: string;
  version: number;
  concealed: boolean;
  busy: boolean;
  readOnly: boolean;
  onUpload: (file: File, slot: number) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
};

export default function CampaignArtwork({
  organisationId,
  campaignId,
  version,
  concealed,
  busy,
  readOnly,
  onUpload,
  onRemove,
}: Props) {
  const [items, setItems] = useState<CampaignMedia[]>([]);
  const [loading, setLoading] = useState(true);
  const [authorised, setAuthorised] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [loadedVersion, setLoadedVersion] = useState(0);
  const [uploading, setUploading] = useState(false);

  const input = useRef<HTMLInputElement>(null);
  const chosenSlot = useRef<number | null>(null);
  const operation = useRef(false);

  useEffect(() => {
    let mounted = true;
    let generation = 0;
    let timer: number | undefined;
    let observedUser: string | null = null;
    let observedToken: string | null = null;

    function conceal(clear = false) {
      generation += 1;
      setAuthorised(false);
      window.clearTimeout(timer);

      if (clear) {
        setItems([]);
        setLoadedVersion(0);
        chosenSlot.current = null;
        if (input.current) input.current.value = '';
      }
    }

    async function load() {
      if (
        !mounted ||
        concealed ||
        document.visibilityState !== 'visible'
      ) return;

      const current = ++generation;

      try {
        const session = await captureOrganisationSession();

        if (!mounted || current !== generation) return;

        if (
          observedUser !== null &&
          observedUser !== session.user.id
        ) {
          setItems([]);
          setLoadedVersion(0);
        }

        observedUser = session.user.id;
        observedToken = session.access_token;

        const result = await getCampaignArtwork(
          session,
          organisationId,
          campaignId
        );

        await assertMutationSession(session);

        if (
          !mounted ||
          current !== generation ||
          document.visibilityState !== 'visible'
        ) return;

        if (result.version !== version) {
          throw new Error('Campaign version changed.');
        }

        setItems(result.items);
        setLoadedVersion(result.version);
        setError('');
        setAuthorised(true);
        setLoading(false);
      } catch {
        if (!mounted || current !== generation) return;

        setItems([]);
        setLoadedVersion(0);
        setAuthorised(false);
        setLoading(false);
        setError('Unable to confirm artwork access.');
      }
    }

    function schedule() {
      window.clearTimeout(timer);

      if (
        !concealed &&
        document.visibilityState === 'visible'
      ) {
        timer = window.setTimeout(() => void load(), 50);
      }
    }

    const { data: { subscription } } =
      supabase.auth.onAuthStateChange((event, next) => {
        if (event === 'INITIAL_SESSION') return;

        if (
          event !== 'SIGNED_OUT' &&
          observedUser === next?.user.id &&
          observedToken === next?.access_token
        ) return;

        const hardChange =
          event === 'SIGNED_OUT' ||
          !next ||
          (
            observedUser !== null &&
            observedUser !== next.user.id
          );

        conceal(hardChange);
        schedule();
      });

    function onVisibility() {
      conceal();
      schedule();
    }

    document.addEventListener(
      'visibilitychange',
      onVisibility
    );

    schedule();

    // Refresh permissions and signed URLs before expiry.
    const interval = window.setInterval(() => {
      if (
        !operation.current &&
        document.visibilityState === 'visible'
      ) {
        conceal();
        schedule();
      }
    }, 240000);

    return () => {
      mounted = false;
      generation += 1;

      window.clearTimeout(timer);
      window.clearInterval(interval);
      subscription.unsubscribe();

      document.removeEventListener(
        'visibilitychange',
        onVisibility
      );
    };
  }, [
    organisationId,
    campaignId,
    version,
    concealed,
    revision,
  ]);

  const visible =
    authorised &&
    !concealed &&
    loadedVersion === version;

  const disabled =
    !visible ||
    busy ||
    uploading ||
    readOnly;

  const cover = items.find(item => item.sort_order === 0);

  const gallery = items
    .filter(item => item.sort_order > 0)
    .sort((a, b) => a.sort_order - b.sort_order);

  const nextSlot = Array.from(
    { length: 9 },
    (_, index) => index + 1
  ).find(slot =>
    !items.some(item => item.sort_order === slot)
  );

  function choose(slot: number) {
    if (disabled || operation.current) return;

    chosenSlot.current = slot;
    input.current?.click();
  }

  async function selectedFile(file?: File) {
    const slot = chosenSlot.current;

    chosenSlot.current = null;

    if (input.current) input.current.value = '';

    if (
      !file ||
      slot === null ||
      disabled ||
      operation.current
    ) return;

    try {
      validateCampaignImage(file);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Invalid image.'
      );
      return;
    }

    operation.current = true;
    setUploading(true);
    setError('');

    try {
      await onUpload(file, slot);
    } finally {
      operation.current = false;
      setUploading(false);
    }
  }

  function imageTile(item: CampaignMedia) {
    return (
      <div
        key={item.id}
        className={
          item.kind === 'cover'
            ? styles.cover
            : styles.tile
        }
      >
        {item.status === 'ready' && item.signedUrl ? (
          <img
            src={item.signedUrl}
            alt={
              item.kind === 'cover'
                ? 'Campaign cover'
                : 'Campaign artwork'
            }
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
          />
        ) : (
          <span className={styles.placeholder}>
            {item.status === 'pending'
              ? 'Incomplete upload'
              : 'Image unavailable'}
          </span>
        )}

        {!readOnly && (
          <button
            type="button"
            className={styles.remove}
            aria-label="Remove campaign image"
            disabled={disabled}
            onClick={() => void onRemove(item.id)}
          >
            ×
          </button>
        )}
      </div>
    );
  }

  return (
    <section className={styles.artwork}>
      <div className={styles.heading}>
        <strong>Campaign artwork</strong>

        {uploading && (
          <small role="status">Preparing and uploading...</small>
        )}
      </div>

      <input
        ref={input}
        type="file"
        accept={CAMPAIGN_IMAGE_ACCEPT}
        hidden
        onChange={event => {
          void selectedFile(event.target.files?.[0]);
        }}
      />

      {error && (
        <div className={styles.error} role="alert">
          {error}

          {!visible && (
            <button
              type="button"
              disabled={busy || concealed}
              onClick={() => setRevision(old => old + 1)}
            >
              Retry
            </button>
          )}
        </div>
      )}

      {!visible && !error && (
        <small role="status">
          {loading ? 'Loading artwork...' : 'Checking artwork...'}
        </small>
      )}

      <div
        inert={!visible}
        aria-hidden={!visible || undefined}
        style={{ visibility: visible ? 'visible' : 'hidden' }}
      >
        {cover ? imageTile(cover) : (
          !readOnly && (
            <button
              type="button"
              className={styles.addCover}
              disabled={disabled}
              onClick={() => choose(0)}
            >
              + Add cover
            </button>
          )
        )}

        <div className={styles.gallery}>
          {gallery.map(imageTile)}

          {!readOnly && nextSlot !== undefined && (
            <button
              type="button"
              className={styles.addPhoto}
              disabled={disabled}
              onClick={() => choose(nextSlot)}
            >
              + Add photo
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
