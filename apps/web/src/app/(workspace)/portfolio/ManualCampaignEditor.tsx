'use client';

import { useState, type FormEvent } from 'react';

import type {
  CampaignPlatform,
  ManualCampaign,
  ManualCampaignInput,
} from '../../../lib/manualCampaigns';

import styles from './portfolio.module.css';

type Props = {
  campaign?: ManualCampaign;
  platforms: CampaignPlatform[];
  disabled: boolean;
  onSave: (input: ManualCampaignInput) => void;
  onCancel: () => void;
};

export default function ManualCampaignEditor({
  campaign,
  platforms,
  disabled,
  onSave,
  onCancel,
}: Props) {
  const [form, setForm] = useState({
    name: campaign?.name ?? '',
    brandName: campaign?.brand_name ?? '',
    hashtag: campaign?.hashtag ?? '',
    creatorRole: campaign?.creator_role ?? '',
    description: campaign?.description ?? '',
    startDate: campaign?.start_date ?? '',
    endDate: campaign?.end_date ?? '',
    showDates: campaign?.show_dates ?? false,
    platforms: [...(campaign?.platforms ?? [])],
  });

  const [expanded, setExpanded] = useState(
    Boolean(
      campaign?.hashtag ||
      campaign?.start_date ||
      campaign?.end_date,
    ),
  );

  function updateText(
    field:
      | 'name'
      | 'brandName'
      | 'hashtag'
      | 'creatorRole'
      | 'description'
      | 'startDate'
      | 'endDate',
    value: string,
  ) {
    setForm(previous => ({
      ...previous,
      [field]: value,
    }));
  }

  function togglePlatform(code: string) {
    setForm(previous => ({
      ...previous,
      platforms: previous.platforms.includes(code)
        ? previous.platforms.filter(item => item !== code)
        : [...previous.platforms, code],
    }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (disabled) return;

    onSave({
      ...form,
      platforms: [...form.platforms],
    });
  }

  const availablePlatforms = [
    ...platforms,
    ...form.platforms
      .filter(code => !platforms.some(item => item.code === code))
      .map(code => ({
        code,
        name: `${code} (unavailable)`,
      })),
  ];

  return (
    <form className={styles.form} onSubmit={submit}>
      <h3>
        {campaign ? 'Edit campaign' : 'Add campaign experience'}
      </h3>

      <p className={styles.muted}>
        Record your work independently of an organisation.
      </p>

      <label>
        Campaign name
        <input
          required
          maxLength={150}
          placeholder="e.g. Summer collection launch"
          value={form.name}
          disabled={disabled}
          onChange={event =>
            updateText('name', event.target.value)
          }
        />
      </label>

      <label>
        Brand
        <input
          maxLength={150}
          placeholder="Who did you work with?"
          value={form.brandName}
          disabled={disabled}
          onChange={event =>
            updateText('brandName', event.target.value)
          }
        />
      </label>

      <label>
        Your role
        <input
          maxLength={150}
          placeholder="e.g. Content creator"
          value={form.creatorRole}
          disabled={disabled}
          onChange={event =>
            updateText('creatorRole', event.target.value)
          }
        />
      </label>

      <label>
        Your contribution
        <textarea
          rows={3}
          maxLength={5000}
          placeholder="Tell us about your work..."
          value={form.description}
          disabled={disabled}
          onChange={event =>
            updateText('description', event.target.value)
          }
        />
      </label>

      <fieldset
        disabled={disabled}
        style={{
          border: 0,
          padding: 0,
          margin: 0,
          minWidth: 0,
        }}
      >
        <legend style={{ marginBottom: 8 }}>
          Platforms
        </legend>

        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 6,
        }}>
          {availablePlatforms.map(platform => {
            const selected = form.platforms.includes(
              platform.code,
            );

            return (
              <button
                key={platform.code}
                type="button"
                aria-pressed={selected}
                className={
                  selected
                    ? styles.primary
                    : styles.secondary
                }
                style={{
                  padding: '5px 10px',
                  fontSize: 12,
                }}
                onClick={() => togglePlatform(platform.code)}
              >
                {platform.name}
              </button>
            );
          })}
        </div>
      </fieldset>

      <button
        type="button"
        className={styles.textButton}
        aria-expanded={expanded}
        disabled={disabled}
        onClick={() => setExpanded(previous => !previous)}
      >
        {expanded ? 'Fewer details' : '+ Hashtag and dates'}
      </button>

      {expanded && (
        <>
          <label>
            Campaign hashtags
            <input
              maxLength={1019}
              placeholder="#CampaignName #Fashion"
              value={form.hashtag}
              disabled={disabled}
              onChange={event =>
                updateText('hashtag', event.target.value)
              }
            />
          </label>

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 8,
          }}>
            <label style={{ minWidth: 0 }}>
              Start date
              <input
                type="date"
                style={{ width: '100%', minWidth: 0 }}
                value={form.startDate}
                disabled={disabled}
                onChange={event =>
                  updateText('startDate', event.target.value)
                }
              />
            </label>

            <label style={{ minWidth: 0 }}>
              End date
              <input
                type="date"
                style={{ width: '100%', minWidth: 0 }}
                min={form.startDate || undefined}
                value={form.endDate}
                disabled={disabled}
                onChange={event =>
                  updateText('endDate', event.target.value)
                }
              />
            </label>
          </div>

          <label style={{
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
          }}>
            <input
              type="checkbox"
              style={{ width: 'auto' }}
              checked={form.showDates}
              disabled={disabled}
              onChange={event =>
                setForm(previous => ({
                  ...previous,
                  showDates: event.target.checked,
                }))
              }
            />
            Include dates when shared
          </label>
        </>
      )}

      <p className={styles.muted}>
        Public experience. Not organisation-accredited.
      </p>

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.secondary}
          disabled={disabled}
          onClick={onCancel}
        >
          Cancel
        </button>

        <button
          type="submit"
          className={styles.primary}
          disabled={disabled || !form.name.trim()}
        >
          {disabled
            ? 'Please wait...'
            : campaign
              ? 'Save changes'
              : 'Add campaign'}
        </button>
      </div>
    </form>
  );
}
