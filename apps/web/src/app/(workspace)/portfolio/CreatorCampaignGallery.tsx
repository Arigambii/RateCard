'use client';

/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { assertMutationSession, type MutationSession } from '../../../lib/sessionMutation';
import {
  CREATOR_CAMPAIGN_IMAGE_ACCEPT,
  MAX_CREATOR_CAMPAIGN_IMAGES,
  getCreatorCampaignImages,
  uploadCreatorCampaignImage,
  finalizeCreatorCampaignImage,
  removeCreatorCampaignImage,
  reorderCreatorCampaignImages,
  validateCreatorCampaignImage,
  type CreatorCampaignImage,
  type CreatorCampaignParent,
} from '../../../lib/creatorCampaignMedia';
import styles from './creatorCampaignGallery.module.css';

type Props = {
  kind: CreatorCampaignParent['kind'];
  campaignId: string;
  readOnly: boolean;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
};

/**
 * Invalidate outstanding operations during lifecycle cleanup.
 * The current generation must be incremented, not a captured value.
 */
function invalidateGeneration(counter: { current: number }) {
  counter.current += 1;
}

async function captureSession(): Promise<MutationSession> {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session) throw new Error('Session unavailable.');
  const session = {
    user: { id: data.session.user.id },
    access_token: data.session.access_token,
  };
  await assertMutationSession(session);
  return session;
}

function ImageViewer({ image, onClose }: {
  image: CreatorCampaignImage;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);

  return (
    <dialog
      ref={dialog}
      className={styles.viewer}
      aria-label="Campaign photo preview"
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className={styles.viewerContent}>
        <button type="button" className={styles.close} onClick={onClose}>
          Close
        </button>
        {image.signedUrl && (
          <img src={image.signedUrl} alt="Campaign evidence" referrerPolicy="no-referrer" />
        )}
      </div>
    </dialog>
  );
}

export default function CreatorCampaignGallery({
  kind, campaignId, readOnly, disabled, onBusyChange,
}: Props) {
  const [items, setItems] = useState<CreatorCampaignImage[]>([]);
  const [validated, setValidated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [working, setWorking] = useState('');
  const [revision, setRevision] = useState(0);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  const generation = useRef(0);
  const activeOperation = useRef(false);
  const sessionRef = useRef<MutationSession | null>(null);
  const observedSession = useRef<MutationSession | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      invalidateGeneration(generation);
      sessionRef.current = null;
      onBusyChange(false);
    };
  }, [onBusyChange]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const parent: CreatorCampaignParent = kind === 'manual'
      ? { kind: 'manual', id: campaignId }
      : { kind: 'linked', id: campaignId };

    function invalidate() {
      invalidateGeneration(generation);
      sessionRef.current = null;
      setValidated(false);
      setItems([]);
      setViewerId(null);
      if (input.current) input.current.value = '';
    }

    async function load() {
      if (!active || document.visibilityState !== 'visible') return;
      invalidate();
      const current = generation.current;
      setLoading(true);
      setLoadError('');
      try {
        const session = await captureSession();
        if (!active || generation.current !== current) return;
        observedSession.current = session;
        const result = await getCreatorCampaignImages(session, parent);
        await assertMutationSession(session);
        if (!active || generation.current !== current || document.visibilityState !== 'visible') return;
        sessionRef.current = session;
        setItems(result);
        setValidated(true);
      } catch {
        if (!active || generation.current !== current) return;
        setLoadError('Unable to confirm campaign photo access. Retry to check again.');
      } finally {
        if (active && generation.current === current) setLoading(false);
      }
    }

    function schedule() {
      clearTimeout(timer);
      if (active && document.visibilityState === 'visible') {
        timer = setTimeout(() => void load(), 50);
      }
    }

    function visibilityChanged() {
      invalidate();
      schedule();
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'INITIAL_SESSION') return;
      const previous = observedSession.current;
      if (event !== 'SIGNED_OUT' && previous && next &&
          previous.user.id === next.user.id && previous.access_token === next.access_token) return;
      invalidate();
      setActionError('');
      setNotice('');
      if (next && event !== 'SIGNED_OUT') schedule();
      else {
        clearTimeout(timer);
        observedSession.current = null;
        setLoading(false);
        setLoadError('Sign in to access campaign photos.');
      }
    });
    document.addEventListener('visibilitychange', visibilityChanged);
    const interval = window.setInterval(() => {
      if (!activeOperation.current && document.visibilityState === 'visible') {
        invalidate();
        schedule();
      }
    }, 240000);
    schedule();
    return () => {
      active = false;
      invalidateGeneration(generation);
      sessionRef.current = null;
      clearTimeout(timer);
      window.clearInterval(interval);
      subscription.unsubscribe();
      document.removeEventListener('visibilitychange', visibilityChanged);
    };
  }, [kind, campaignId, revision]);

  const visible = validated;
  const blocked = disabled || readOnly || !visible || !!working;
  const hasPending = items.some(item => item.status === 'pending');
  const viewer = visible ? items.find(item => item.id === viewerId && item.signedUrl) : undefined;

  function refresh() {
    invalidateGeneration(generation);
    sessionRef.current = null;
    setValidated(false);
    setItems([]);
    setViewerId(null);
    setLoading(true);
    setRevision(value => value + 1);
  }

  async function run(
    label: string,
    action: (session: MutationSession, parent: CreatorCampaignParent, isCurrent: () => boolean) => Promise<unknown>,
    success: string,
  ) {
    const session = sessionRef.current;
    if (!session || blocked || activeOperation.current || document.visibilityState !== 'visible') return;
    const parent: CreatorCampaignParent = kind === 'manual'
      ? { kind: 'manual', id: campaignId }
      : { kind: 'linked', id: campaignId };
    const current = generation.current;
    const isCurrent = () => mounted.current && generation.current === current &&
      document.visibilityState === 'visible' && sessionRef.current === session;
    activeOperation.current = true;
    onBusyChange(true);
    setWorking(label);
    setActionError('');
    setNotice('');
    setViewerId(null);
    try {
      await assertMutationSession(session);
      if (!isCurrent()) return;
      await action(session, parent, isCurrent);
      await assertMutationSession(session);
      if (isCurrent()) setNotice(success);
    } catch {
      if (isCurrent()) setActionError('Unable to confirm the photo operation. Check the refreshed gallery before retrying.');
    } finally {
      activeOperation.current = false;
      if (mounted.current) {
        setWorking('');
        onBusyChange(false);
        refresh();
      }
    }
  }

  function selectedFile(file?: File) {
    if (input.current) input.current.value = '';
    if (!file || blocked || activeOperation.current || items.length >= MAX_CREATOR_CAMPAIGN_IMAGES) return;
    try {
      validateCreatorCampaignImage(file);
    } catch {
      setActionError('Choose a JPEG, PNG or WebP image up to 10 MB.');
      return;
    }
    void run('Preparing and uploading photo...',
      (session, parent, isCurrent) => uploadCreatorCampaignImage(session, parent, file, isCurrent),
      'Photo added.');
  }

  function move(index: number, delta: number) {
    const destination = index + delta;
    if (blocked || hasPending || destination < 0 || destination >= items.length) return;
    const expected = items.map(item => item.id);
    const next = [...expected];
    [next[index], next[destination]] = [next[destination], next[index]];
    void run('Saving photo order...',
      (session, parent, isCurrent) => reorderCreatorCampaignImages(session, parent, expected, next, isCurrent),
      'Photo order saved.');
  }

  function remove(item: CreatorCampaignImage) {
    if (blocked || !window.confirm('Remove this photo from your campaign?')) return;
    void run('Removing photo...',
      (session, parent, isCurrent) => removeCreatorCampaignImage(session, parent, item.id, isCurrent),
      'Photo removed.');
  }

  return (
    <section className={styles.gallery} aria-label="Private campaign photos">
      <div className={styles.heading}>
        <strong>Campaign photos</strong>
        {visible && <small>{items.length}/{MAX_CREATOR_CAMPAIGN_IMAGES}</small>}
        <button type="button" className={styles.control} disabled={!!working || disabled} onClick={refresh}>
          Refresh
        </button>
      </div>
      <small className={styles.muted}>Private creator evidence. Not organisation artwork.</small>
      {readOnly && <small className={styles.muted}>Photo editing unavailable for this campaign status.</small>}
      <input ref={input} type="file" accept={CREATOR_CAMPAIGN_IMAGE_ACCEPT} hidden
        onChange={event => selectedFile(event.target.files?.[0])} />
      {working && <p role="status" className={styles.muted}>{working}</p>}
      {!visible && loading && !working && <p role="status" className={styles.muted}>Checking photo access...</p>}
      {loadError && <p role="alert" className={styles.error}>{loadError}</p>}
      {actionError && <p role="alert" className={styles.error}>{actionError}</p>}
      {notice && visible && <p role="status" className={styles.muted}>{notice}</p>}
      {visible && (
        <>
          <div className={styles.grid}>
            {items.map((item, index) => (
              <div key={item.id} className={styles.tile}>
                {item.status === 'ready' && item.signedUrl ? (
                  <button type="button" className={styles.preview} disabled={!!working || disabled}
                    aria-label={`View photo ${index + 1}`} onClick={() => setViewerId(item.id)}>
                    <img src={item.signedUrl} alt={`Campaign photo ${index + 1}`} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                  </button>
                ) : (
                  <div className={styles.placeholder}>{item.status === 'pending' ? 'Incomplete upload' : 'Photo unavailable'}</div>
                )}
                {!readOnly && (
                  <div className={styles.tileActions}>
                    {item.status === 'pending' ? (
                      <button type="button" className={styles.control} disabled={blocked}
                        onClick={() => void run('Checking uploaded photo...',
                          (session, parent, isCurrent) => finalizeCreatorCampaignImage(session, parent, item.id, isCurrent),
                          'Photo recovered.')}>
                        Retry finish
                      </button>
                    ) : (
                      <>
                        <button type="button" className={styles.control} aria-label={`Move photo ${index + 1} earlier`}
                          disabled={blocked || hasPending || index === 0} onClick={() => move(index, -1)}>Earlier</button>
                        <button type="button" className={styles.control} aria-label={`Move photo ${index + 1} later`}
                          disabled={blocked || hasPending || index === items.length - 1} onClick={() => move(index, 1)}>Later</button>
                      </>
                    )}
                    <button type="button" className={styles.remove} disabled={blocked}
                      aria-label={`Remove photo ${index + 1}`} onClick={() => remove(item)}>Remove</button>
                  </div>
                )}
              </div>
            ))}
            {!readOnly && items.length < MAX_CREATOR_CAMPAIGN_IMAGES && (
              <button type="button" className={styles.add} disabled={blocked} onClick={() => input.current?.click()}>
                <span aria-hidden="true">+</span> Add photo
              </button>
            )}
          </div>
          {readOnly && items.length === 0 && <p className={styles.muted}>No campaign photos.</p>}
          {hasPending && !readOnly && <p className={styles.muted}>Finish or remove incomplete uploads before reordering. If finishing fails, remove the reservation and select the original image again.</p>}
          {viewer && <ImageViewer image={viewer} onClose={() => setViewerId(null)} />}
        </>
      )}
    </section>
  );
}
