'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';

import Link from 'next/link';

import {
  archiveItem,
  cancelRequest,
  formatPrice,
  getCurrentIdentity,
  getIncomingRequests,
  getMyRateCard,
  getOutgoingRequests,
  listCurrencies,
  pricingLabels,
  respondToRequest,
  revokeGrant,
  savePackage,
  saveRateCard,
  saveService,
  setCardStatus,
  visibilityLabels,
  type AccessRequest,
  type CardInput,
  type Currency,
  type PackageInput,
  type PricingModel,
  type RateCardWorkspace,
  type Service,
  type ServiceInput,
  type ServicePackage,
} from '../../../lib/rateCards';

import {
  errorMessage,
  getMyExternalPlatforms,
  type ExternalAccount,
} from '../../../lib/externalPlatforms';

import styles from './rate-card.module.css';

type Tab =
  | 'services'
  | 'packages'
  | 'settings'
  | 'incoming'
  | 'outgoing'
  | 'preview';

type Snapshot = {
  identityId: string;
  workspace: RateCardWorkspace | null;
  currencies: Currency[];
  platforms: ExternalAccount[];
  incoming: AccessRequest[];
  outgoing: AccessRequest[];
};

const newCard = (): CardInput => ({
  title: 'My rate card',
  currency: 'ZAR',
  introduction: '',
  terms: '',
  visibility: 'private',
});

const newService = (): ServiceInput => ({
  name: '',
  description: '',
  model: 'fixed',
  amount: '',
  billingUnit: 'Per project',
  externalAccountId: '',
  deliveryDays: '',
  terms: '',
  sortOrder: 0,
});

const newPackage = (): PackageInput => ({
  name: '',
  description: '',
  model: 'fixed',
  amount: '',
  terms: '',
  sortOrder: 0,
  items: [],
});

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label>
      {label}
      {children}
    </label>
  );
}

function TextField({
  label,
  value,
  change,
  maxLength,
  required,
  multiline,
  placeholder,
}: {
  label: string;
  value: string;
  change: (value: string) => void;
  maxLength?: number;
  required?: boolean;
  multiline?: boolean;
  placeholder?: string;
}) {
  return (
    <Field label={label}>
      {multiline ? (
        <textarea
          className={styles.input}
          value={value}
          onChange={(event) => change(event.target.value)}
          maxLength={maxLength}
          required={required}
          placeholder={placeholder}
        />
      ) : (
        <input
          className={styles.input}
          value={value}
          onChange={(event) => change(event.target.value)}
          maxLength={maxLength}
          required={required}
          placeholder={placeholder}
        />
      )}
    </Field>
  );
}

function PricingFields({
  model,
  amount,
  currency,
  onModel,
  onAmount,
}: {
  model: PricingModel;
  amount: string;
  currency: string;
  onModel: (value: PricingModel) => void;
  onAmount: (value: string) => void;
}) {
  return (
    <>
      <Field label="Pricing model">
        <select
          className={styles.input}
          value={model}
          onChange={(event) =>
            onModel(event.target.value as PricingModel)
          }
        >
          {Object.entries(pricingLabels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </Field>

      {model !== 'quotation' && (
        <Field label={`Amount (${currency})`}>
          <input
            className={styles.input}
            inputMode="decimal"
            value={amount}
            onChange={(event) => onAmount(event.target.value)}
            placeholder="0.00"
            maxLength={14}
            required
          />
        </Field>
      )}
    </>
  );
}

async function loadSnapshot(): Promise<Snapshot | null> {
  const identityId = await getCurrentIdentity();

  if (!identityId) return null;

  const [
    workspace,
    currencies,
    platforms,
    incoming,
    outgoing,
  ] = await Promise.all([
    getMyRateCard(identityId),
    listCurrencies(),
    getMyExternalPlatforms(identityId),
    getIncomingRequests(identityId),
    getOutgoingRequests(),
  ]);

  return {
    identityId,
    workspace,
    currencies,
    platforms,
    incoming,
    outgoing,
  };
}

export default function RateCardPage() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const [tab, setTab] = useState<Tab>('services');

  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [cardForm, setCardForm] = useState<CardInput>(newCard);

  const [serviceForm, setServiceForm] =
    useState<ServiceInput>(newService);

  const [packageForm, setPackageForm] =
    useState<PackageInput>(newPackage);

  const [editingService, setEditingService] =
    useState<Service | null>(null);

  const [editingPackage, setEditingPackage] =
    useState<ServicePackage | null>(null);

  const [showServiceForm, setShowServiceForm] = useState(false);
  const [showPackageForm, setShowPackageForm] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const [duration, setDuration] = useState('30');

  const [incomingPage, setIncomingPage] = useState(0);
  const [outgoingPage, setOutgoingPage] = useState(0);

  const operation = useRef(false);

  const applySnapshot = useCallback((data: Snapshot | null) => {
    setSnapshot(data);
    setFailed(false);
    setIncomingPage(0);
    setOutgoingPage(0);

    const card = data?.workspace?.rate_card;

    setCardForm(
      card
        ? {
            title: card.title,
            currency: card.currency_code,
            introduction: card.introduction ?? '',
            terms: card.commercial_terms ?? '',
            visibility: card.visibility,
          }
        : newCard()
    );
  }, []);

  useEffect(() => {
    let active = true;

    loadSnapshot()
      .then((data) => {
        if (active) applySnapshot(data);
      })
      .catch((failure: unknown) => {
        if (!active) return;

        setFailed(true);
        setError(errorMessage(failure));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [applySnapshot]);

  function closeEditors() {
    setShowServiceForm(false);
    setShowPackageForm(false);
    setEditingService(null);
    setEditingPackage(null);
  }

  async function refresh() {
    if (operation.current) return;

    operation.current = true;
    setBusy(true);
    setError('');
    setMessage('');

    try {
      applySnapshot(await loadSnapshot());
      closeEditors();
    } catch (failure) {
      setSnapshot(null);
      setFailed(true);
      setError(errorMessage(failure));
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  async function mutate(
    action: () => Promise<unknown>,
    successMessage: string
  ) {
    if (operation.current || failed) return;

    operation.current = true;
    setBusy(true);
    setError('');
    setMessage('');

    try {
      await action();

      setMessage(successMessage);
      closeEditors();

      try {
        applySnapshot(await loadSnapshot());
      } catch {
        setSnapshot(null);
        setFailed(true);
        setError(
          'Your change was saved. Refresh before making another change.'
        );
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  async function changeRequestPage(
    direction: 'incoming' | 'outgoing',
    page: number
  ) {
    if (!snapshot || operation.current || page < 0) return;

    operation.current = true;
    setBusy(true);
    setError('');

    try {
      const records =
        direction === 'incoming'
          ? await getIncomingRequests(
              snapshot.identityId,
              page * 50
            )
          : await getOutgoingRequests(page * 50);

      setSnapshot((previous) =>
        previous
          ? { ...previous, [direction]: records }
          : previous
      );

      if (direction === 'incoming') {
        setIncomingPage(page);
      } else {
        setOutgoingPage(page);
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  const workspace = snapshot?.workspace;
  const card = workspace?.rate_card;

  const services = workspace?.services ?? [];
  const packages = workspace?.packages ?? [];

  const activeServices = services.filter(
    (service) => service.status === 'active'
  );

  const activePackages = packages.filter(
    (item) => item.status === 'active'
  );

  const activePlatforms =
    snapshot?.platforms.filter(
      (platform) => platform.status === 'active'
    ) ?? [];

  const readOnly = card?.status === 'archived';

  const currency = card?.currency_code ?? cardForm.currency;

  function submitCard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!snapshot) return;

    void mutate(
      () => saveRateCard(
        snapshot.identityId,
        cardForm,
        card
      ),
      card ? 'Rate card settings saved.' : 'Your rate card is ready.'
    );
  }

  function openService(service?: Service) {
    closeEditors();
    setEditingService(service ?? null);

    setServiceForm(
      service
        ? {
            name: service.name,
            description: service.description ?? '',
            model: service.pricing_model,
            amount: String(service.amount ?? ''),
            billingUnit: service.billing_unit,
            externalAccountId: service.external_account_id ?? '',
            deliveryDays: String(
              service.estimated_delivery_days ?? ''
            ),
            terms: service.commercial_terms ?? '',
            sortOrder: service.sort_order,
          }
        : newService()
    );

    setShowServiceForm(true);
  }

  function openPackage(item?: ServicePackage) {
    closeEditors();
    setEditingPackage(item ?? null);

    setPackageForm(
      item
        ? {
            name: item.name,
            description: item.description ?? '',
            model: item.pricing_model,
            amount: String(item.amount ?? ''),
            terms: item.commercial_terms ?? '',
            sortOrder: item.sort_order,
            items: item.items.map((entry) => ({
              service_id: entry.service_id,
              quantity: entry.quantity,
              notes: entry.notes ?? '',
            })),
          }
        : newPackage()
    );

    setShowPackageForm(true);
  }

  function submitService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    console.info('[RateCard] Service submission triggered');

    setError('');
    setMessage('');

    if (!workspace) {
      setError('Rate card workspace is unavailable. Refresh and try again.');
      return;
    }

    if (operation.current || busy) {
      setError('Another operation is currently in progress.');
      return;
    }

    if (readOnly) {
      setError('Archived rate cards cannot be modified.');
      return;
    }

    if (!serviceForm.name.trim()) {
      setError('Please enter a service name.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (!serviceForm.billingUnit.trim()) {
      setError('Please enter a billing unit.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (
      serviceForm.model !== 'quotation' &&
      !serviceForm.amount.trim()
    ) {
      setError('Please enter a service amount.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    void mutate(
      async () => {
        try {
          const result = await saveService(
            workspace,
            serviceForm,
            editingService ?? undefined
          );

          console.info('[RateCard] Service saved successfully');

          return result;
        } catch (failure) {
          console.error('[RateCard] Service save failed', failure);
          window.scrollTo({ top: 0, behavior: 'smooth' });
          throw failure;
        }
      },
      'Service saved.'
    );
  }

  function submitPackage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!workspace) return;

    void mutate(
      () => savePackage(
        workspace,
        packageForm,
        editingPackage ?? undefined
      ),
      'Package saved.'
    );
  }

  function toggleService(serviceId: string, selected: boolean) {
    setPackageForm((previous) => ({
      ...previous,
      items: selected
        ? [
            ...previous.items.filter(
              (item) => item.service_id !== serviceId
            ),
            {
              service_id: serviceId,
              quantity: 1,
              notes: '',
            },
          ]
        : previous.items.filter(
            (item) => item.service_id !== serviceId
          ),
    }));
  }

  function updateDeliverable(
    serviceId: string,
    changes: {
      quantity?: number;
      notes?: string;
    }
  ) {
    setPackageForm((previous) => ({
      ...previous,
      items: previous.items.map((item) =>
        item.service_id === serviceId
          ? { ...item, ...changes }
          : item
      ),
    }));
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: 'services', label: 'Services' },
    { key: 'packages', label: 'Packages' },
    { key: 'settings', label: 'Settings' },
    { key: 'incoming', label: 'Access requests' },
    { key: 'outgoing', label: 'Requested cards' },
    { key: 'preview', label: 'Preview' },
  ];

  return (
    <main className={styles.workspace}>
      <Link href="/profile" className={styles.link}>
        Back to my profile
      </Link>

      <p className={styles.eyebrow}>
        YOUR COMMERCIAL IDENTITY
      </p>

      <h1 className={styles.title}>
        Know your worth.
      </h1>

      <p className={styles.subtitle}>
        Create professional offerings that reflect
        your talent, experience and audience.
      </p>

      <div className={styles.actions}>
        <button
          className={styles.secondary}
          disabled={busy || loading}
          onClick={() => void refresh()}
        >
          Refresh workspace
        </button>
      </div>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {message && (
        <p className={styles.success} role="status">
          {message}
        </p>
      )}

      {loading && <p>Loading your commercial workspace...</p>}

      {!loading && !failed && !snapshot && (
        <section className={styles.panel}>
          <h2>Create your professional identity first</h2>
          <p>
            Your rate card belongs to your professional profile.
          </p>
          <Link href="/profile" className={styles.button}>
            Complete my profile
          </Link>
        </section>
      )}

      {snapshot && !failed && (
        <>
          {card && (
            <>
              <section className={styles.hero}>
                <div className={styles.row}>
                  <span className={styles.heroLabel}>
                    MY RATE CARD
                  </span>

                  <span className={styles.tag}>
                    {card.status}
                  </span>
                </div>

                <h2>{card.title}</h2>

                <p>
                  {card.introduction ||
                    'Define your services. Communicate your value.'}
                </p>

                <div className={styles.stats}>
                  <div>
                    <strong>{activeServices.length}</strong>
                    <span>Services</span>
                  </div>

                  <div>
                    <strong>{activePackages.length}</strong>
                    <span>Packages</span>
                  </div>

                  <div>
                    <strong>{currency}</strong>
                    <span>Currency</span>
                  </div>
                </div>

                <p>{visibilityLabels[card.visibility]}</p>
              </section>

              <nav
                className={styles.tabs}
                aria-label="Rate card workspace"
              >
                {tabs.map((item) => (
                  <button
                    key={item.key}
                    disabled={busy}
                    className={
                      tab === item.key
                        ? styles.activeTab
                        : styles.tab
                    }
                    onClick={() => {
                      closeEditors();
                      setTab(item.key);
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </nav>
            </>
          )}

          {(!card || tab === 'settings') && (
            <section className={styles.panel}>
              <h2>
                {card ? 'Rate card settings' : 'Create your rate card'}
              </h2>

              <form
                className={styles.form}
                onSubmit={submitCard}
              >
                <fieldset
                  disabled={busy || readOnly}
                  className={styles.fieldset}
                >
                  <TextField
                    label="Rate card title"
                    value={cardForm.title}
                    change={(title) =>
                      setCardForm((old) => ({ ...old, title }))
                    }
                    maxLength={120}
                    required
                  />

                  <Field label="Currency">
                    <select
                      className={styles.input}
                      value={cardForm.currency}
                      onChange={(event) =>
                        setCardForm((old) => ({
                          ...old,
                          currency: event.target.value,
                        }))
                      }
                      required
                    >
                      {snapshot.currencies.map((item) => (
                        <option key={item.code} value={item.code}>
                          {item.code} - {item.name}
                        </option>
                      ))}
                    </select>
                  </Field>

                  <TextField
                    label="Commercial introduction"
                    value={cardForm.introduction}
                    change={(introduction) =>
                      setCardForm((old) => ({
                        ...old,
                        introduction,
                      }))
                    }
                    maxLength={2000}
                    multiline
                  />

                  <TextField
                    label="Commercial terms"
                    value={cardForm.terms}
                    change={(terms) =>
                      setCardForm((old) => ({ ...old, terms }))
                    }
                    maxLength={5000}
                    multiline
                  />

                  <Field label="Visibility">
                    <select
                      className={styles.input}
                      value={cardForm.visibility}
                      onChange={(event) =>
                        setCardForm((old) => ({
                          ...old,
                          visibility:
                            event.target.value as CardInput['visibility'],
                        }))
                      }
                    >
                      {Object.entries(visibilityLabels).map(
                        ([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        )
                      )}
                    </select>
                  </Field>

                  <div className={styles.notice}>
                    Public introductions, service names and descriptions
                    must not contain confidential prices. Changing a
                    published restricted card to another visibility
                    invalidates existing access grants.
                  </div>

                  <button className={styles.button} type="submit">
                    {busy ? 'Saving...' : 'Save rate card'}
                  </button>
                </fieldset>
              </form>

              {card && (
                <div className={styles.actions}>
                  {card.status === 'draft' && (
                    <button
                      disabled={busy || activeServices.length === 0}
                      className={styles.button}
                      onClick={() => {
                        if (
                          card.visibility !== 'private' &&
                          !window.confirm(
                            'Publish this rate card with its saved visibility settings?'
                          )
                        ) return;

                        void mutate(
                          () => setCardStatus(card, 'published'),
                          'Rate card published.'
                        );
                      }}
                    >
                      Publish rate card
                    </button>
                  )}

                  {card.status === 'published' && (
                    <button
                      disabled={busy}
                      className={styles.secondary}
                      onClick={() => {
                        if (!window.confirm(
                          'Unpublish this rate card? Restricted access grants will be invalidated.'
                        )) return;

                        void mutate(
                          () => setCardStatus(card, 'draft'),
                          'Rate card returned to draft.'
                        );
                      }}
                    >
                      Unpublish
                    </button>
                  )}

                  {card.status !== 'archived' ? (
                    <button
                      disabled={busy}
                      className={styles.danger}
                      onClick={() => {
                        if (!window.confirm('Archive this rate card?')) return;

                        void mutate(
                          () => setCardStatus(card, 'archived'),
                          'Rate card archived.'
                        );
                      }}
                    >
                      Archive rate card
                    </button>
                  ) : (
                    <button
                      disabled={busy}
                      className={styles.secondary}
                      onClick={() =>
                        void mutate(
                          () => setCardStatus(card, 'draft'),
                          'Rate card restored to draft.'
                        )
                      }
                    >
                      Restore draft
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          {card && tab === 'services' && (
            <>
              <div className={styles.row}>
                <h2>Services</h2>

                <button
                  className={styles.button}
                  disabled={busy || readOnly}
                  onClick={() => openService()}
                >
                  + Add service
                </button>
              </div>

              {activeServices.length === 0 && (
                <p className={styles.notice}>
                  What do you offer? Add your first service.
                  It can be anything from a sponsored post
                  to a professional consultation.
                </p>
              )}

              {showServiceForm && (
                <section className={styles.panel}>
                  <h2>
                    {editingService ? 'Edit service' : 'New service'}
                  </h2>

                  <form
                    className={styles.form}
                    noValidate
                    onSubmit={submitService}
                  >
                    <fieldset
                      className={styles.fieldset}
                      disabled={busy || readOnly}
                    >
                      <TextField
                        label="Service name"
                        value={serviceForm.name}
                        change={(name) =>
                          setServiceForm((old) => ({ ...old, name }))
                        }
                        maxLength={150}
                        required
                        placeholder="Sponsored Instagram post"
                      />

                      <TextField
                        label="Description and deliverables"
                        value={serviceForm.description}
                        change={(description) =>
                          setServiceForm((old) => ({
                            ...old,
                            description,
                          }))
                        }
                        maxLength={3000}
                        multiline
                      />

                      <Field label="External platform account">
                        <select
                          className={styles.input}
                          value={serviceForm.externalAccountId}
                          onChange={(event) =>
                            setServiceForm((old) => ({
                              ...old,
                              externalAccountId: event.target.value,
                            }))
                          }
                        >
                          <option value="">
                            Independent service
                          </option>

                          {serviceForm.externalAccountId &&
                            !activePlatforms.some(
                              (platform) =>
                                platform.account_id ===
                                serviceForm.externalAccountId
                            ) && (
                              <option value={serviceForm.externalAccountId}>
                                Unavailable account - select another
                              </option>
                            )}

                          {activePlatforms.map((platform) => (
                            <option
                              key={platform.account_id}
                              value={platform.account_id}
                            >
                              {platform.platform_name}
                              {' - '}
                              {platform.account_name}
                              {platform.visibility === 'private'
                                ? ' (Private)'
                                : ''}
                            </option>
                          ))}
                        </select>
                      </Field>

                      <PricingFields
                        model={serviceForm.model}
                        amount={serviceForm.amount}
                        currency={currency}
                        onModel={(model) =>
                          setServiceForm((old) => ({ ...old, model }))
                        }
                        onAmount={(amount) =>
                          setServiceForm((old) => ({ ...old, amount }))
                        }
                      />

                      <TextField
                        label="Billing unit"
                        value={serviceForm.billingUnit}
                        change={(billingUnit) =>
                          setServiceForm((old) => ({
                            ...old,
                            billingUnit,
                          }))
                        }
                        maxLength={80}
                        required
                        placeholder="Per post, per hour, per project"
                      />

                      <TextField
                        label="Estimated delivery days (optional)"
                        value={serviceForm.deliveryDays}
                        change={(deliveryDays) =>
                          setServiceForm((old) => ({
                            ...old,
                            deliveryDays,
                          }))
                        }
                        maxLength={4}
                      />

                      <TextField
                        label="Service commercial terms"
                        value={serviceForm.terms}
                        change={(terms) =>
                          setServiceForm((old) => ({ ...old, terms }))
                        }
                        maxLength={3000}
                        multiline
                      />

                      <Field label="Display order">
                        <input
                          className={styles.input}
                          type="number"
                          min={0}
                          max={10000}
                          step={1}
                          value={serviceForm.sortOrder}
                          onChange={(event) =>
                            setServiceForm((old) => ({
                              ...old,
                              sortOrder: Number(event.target.value),
                            }))
                          }
                          required
                        />
                      </Field>

                      <div className={styles.actions}>
                        <button
                          className={styles.button}
                          type="submit"
                        >
                          Save service
                        </button>

                        <button
                          type="button"
                          className={styles.secondary}
                          onClick={closeEditors}
                        >
                          Cancel
                        </button>
                      </div>
                    </fieldset>
                  </form>
                </section>
              )}

              <div className={styles.grid}>
                {services.filter(
                  (item) =>
                    item.status === 'active' || showArchived
                ).map((service) => (
                  <article key={service.id} className={styles.card}>
                    <div className={styles.row}>
                      <h3>{service.name}</h3>

                      {service.status === 'archived' && (
                        <span className={styles.tag}>Archived</span>
                      )}
                    </div>

                    <div className={styles.meta}>
                      {service.external_account?.platform_name ??
                        'Independent service'}
                      {' / '}
                      {service.billing_unit}
                    </div>

                    <p className={styles.meta}>
                      {service.description}
                    </p>

                    <div className={styles.price}>
                      {formatPrice(
                        service.amount,
                        service.pricing_model,
                        currency
                      )}
                    </div>

                    {service.external_account?.status === 'archived' && (
                      <p className={styles.notice}>
                        Associated platform archived. This service
                        is excluded from public presentation.
                      </p>
                    )}

                    {service.status === 'active' && !readOnly && (
                      <div className={styles.actions}>
                        <button
                          disabled={busy}
                          className={styles.secondary}
                          onClick={() => openService(service)}
                        >
                          Edit
                        </button>

                        <button
                          disabled={busy}
                          className={styles.danger}
                          onClick={() => {
                            if (!window.confirm(
                              `Archive ${service.name}?`
                            )) return;

                            void mutate(
                              () => archiveItem(card, 'service', service),
                              'Service archived.'
                            );
                          }}
                        >
                          Archive
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>

              {services.some((item) => item.status === 'archived') && (
                <button
                  className={styles.secondary}
                  onClick={() => setShowArchived(!showArchived)}
                >
                  {showArchived ? 'Hide archived' : 'Show archived'}
                </button>
              )}
            </>
          )}

          {card && tab === 'packages' && (
            <>
              <div className={styles.row}>
                <h2>Packages</h2>

                <button
                  className={styles.button}
                  disabled={
                    busy ||
                    readOnly ||
                    activeServices.length === 0
                  }
                  onClick={() => openPackage()}
                >
                  + Add package
                </button>
              </div>

              {activeServices.length === 0 && (
                <p className={styles.notice}>
                  Create individual services before building a package.
                </p>
              )}

              {showPackageForm && (
                <section className={styles.panel}>
                  <h2>
                    {editingPackage ? 'Edit package' : 'New package'}
                  </h2>

                  <form
                    className={styles.form}
                    onSubmit={submitPackage}
                  >
                    <fieldset
                      className={styles.fieldset}
                      disabled={busy || readOnly}
                    >
                      <TextField
                        label="Package name"
                        value={packageForm.name}
                        change={(name) =>
                          setPackageForm((old) => ({ ...old, name }))
                        }
                        maxLength={150}
                        required
                      />

                      <TextField
                        label="Package description"
                        value={packageForm.description}
                        change={(description) =>
                          setPackageForm((old) => ({
                            ...old,
                            description,
                          }))
                        }
                        maxLength={3000}
                        multiline
                      />

                      <h3>Included services</h3>

                      {activeServices.map((service) => {
                        const selected = packageForm.items.find(
                          (item) => item.service_id === service.id
                        );

                        return (
                          <div
                            className={styles.deliverable}
                            key={service.id}
                          >
                            <label className={styles.checkbox}>
                              <input
                                type="checkbox"
                                checked={Boolean(selected)}
                                onChange={(event) =>
                                  toggleService(
                                    service.id,
                                    event.target.checked
                                  )
                                }
                              />

                              {service.name}
                            </label>

                            <span className={styles.meta}>
                              {formatPrice(
                                service.amount,
                                service.pricing_model,
                                currency
                              )}
                              {' / '}
                              {service.billing_unit}
                            </span>

                            {selected && (
                              <>
                                <Field label="Quantity">
                                  <input
                                    className={styles.input}
                                    type="number"
                                    min={1}
                                    max={10000}
                                    step={1}
                                    value={selected.quantity}
                                    onChange={(event) =>
                                      updateDeliverable(
                                        service.id,
                                        {
                                          quantity: Number(
                                            event.target.value
                                          ),
                                        }
                                      )
                                    }
                                    required
                                  />
                                </Field>

                                <TextField
                                  label="Deliverable notes"
                                  value={selected.notes}
                                  change={(notes) =>
                                    updateDeliverable(
                                      service.id,
                                      { notes }
                                    )
                                  }
                                  maxLength={1000}
                                />
                              </>
                            )}
                          </div>
                        );
                      })}

                      <PricingFields
                        model={packageForm.model}
                        amount={packageForm.amount}
                        currency={currency}
                        onModel={(model) =>
                          setPackageForm((old) => ({ ...old, model }))
                        }
                        onAmount={(amount) =>
                          setPackageForm((old) => ({ ...old, amount }))
                        }
                      />

                      <TextField
                        label="Package commercial terms"
                        value={packageForm.terms}
                        change={(terms) =>
                          setPackageForm((old) => ({ ...old, terms }))
                        }
                        maxLength={3000}
                        multiline
                      />

                      <Field label="Display order">
                        <input
                          className={styles.input}
                          type="number"
                          min={0}
                          max={10000}
                          step={1}
                          value={packageForm.sortOrder}
                          onChange={(event) =>
                            setPackageForm((old) => ({
                              ...old,
                              sortOrder: Number(event.target.value),
                            }))
                          }
                          required
                        />
                      </Field>

                      <div className={styles.notice}>
                        Package prices are independently defined.
                        They do not have to equal the sum of the
                        individual service prices.
                      </div>

                      <div className={styles.actions}>
                        <button
                          className={styles.button}
                          type="submit"
                          disabled={packageForm.items.length === 0}
                        >
                          Save package
                        </button>

                        <button
                          className={styles.secondary}
                          type="button"
                          onClick={closeEditors}
                        >
                          Cancel
                        </button>
                      </div>
                    </fieldset>
                  </form>
                </section>
              )}

              <div className={styles.grid}>
                {packages.filter(
                  (item) =>
                    item.status === 'active' || showArchived
                ).map((item) => (
                  <article key={item.id} className={styles.card}>
                    <div className={styles.row}>
                      <h3>{item.name}</h3>

                      {item.status === 'archived' && (
                        <span className={styles.tag}>Archived</span>
                      )}
                    </div>

                    <p>{item.description}</p>

                    {item.items.map((entry) => (
                      <p
                        key={entry.service_id}
                        className={styles.meta}
                      >
                        {entry.quantity} x {entry.service_name}
                        {entry.notes ? ` - ${entry.notes}` : ''}
                      </p>
                    ))}

                    <div className={styles.price}>
                      {formatPrice(
                        item.amount,
                        item.pricing_model,
                        currency
                      )}
                    </div>

                    {item.status === 'active' && !readOnly && (
                      <div className={styles.actions}>
                        <button
                          disabled={busy}
                          className={styles.secondary}
                          onClick={() => openPackage(item)}
                        >
                          Edit package
                        </button>

                        <button
                          disabled={busy}
                          className={styles.danger}
                          onClick={() => {
                            if (!window.confirm(
                              `Archive ${item.name}?`
                            )) return;

                            void mutate(
                              () => archiveItem(card, 'package', item),
                              'Package archived.'
                            );
                          }}
                        >
                          Archive
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>

              {packages.some((item) => item.status === 'archived') && (
                <button
                  className={styles.secondary}
                  onClick={() => setShowArchived(!showArchived)}
                >
                  {showArchived ? 'Hide archived' : 'Show archived'}
                </button>
              )}
            </>
          )}

          {card && tab === 'incoming' && (
            <section className={styles.panel}>
              <h2>Incoming access requests</h2>

              <p>
                Decide who is allowed to see your restricted prices.
              </p>

              <div className={styles.form}>
                <Field label="Approval duration">
                  <select
                    className={styles.input}
                    value={duration}
                    disabled={busy}
                    onChange={(event) =>
                      setDuration(event.target.value)
                    }
                  >
                    <option value="7">7 days</option>
                    <option value="30">30 days</option>
                    <option value="90">90 days</option>
                    <option value="unlimited">
                      Until manually revoked
                    </option>
                  </select>
                </Field>
              </div>

              {snapshot.incoming.length === 0 && (
                <p className={styles.notice}>
                  No incoming requests on this page.
                </p>
              )}

              {snapshot.incoming.map((request) => (
                <article
                  key={request.request_id}
                  className={styles.card}
                >
                  <div className={styles.row}>
                    <h3>{request.requester_display_name}</h3>

                    <span className={styles.tag}>
                      {request.status}
                    </span>
                  </div>

                  <p>{request.message || 'No message included.'}</p>

                  <p className={styles.meta}>
                    Requested{' '}
                    {new Date(
                      request.requested_at
                    ).toLocaleString()}
                  </p>

                  {request.expires_at && (
                    <p className={styles.meta}>
                      Expires{' '}
                      {new Date(
                        request.expires_at
                      ).toLocaleString()}
                    </p>
                  )}

                  {request.status === 'pending' && (
                    <div className={styles.actions}>
                      <button
                        className={styles.button}
                        disabled={
                          busy ||
                          card.status !== 'published' ||
                          card.visibility !== 'on_request'
                        }
                        onClick={() =>
                          void mutate(
                            () => respondToRequest(
                              request,
                              true,
                              duration === 'unlimited'
                                ? null
                                : Number(duration)
                            ),
                            'Pricing access approved.'
                          )
                        }
                      >
                        Approve access
                      </button>

                      <button
                        className={styles.secondary}
                        disabled={busy}
                        onClick={() =>
                          void mutate(
                            () => respondToRequest(
                              request,
                              false,
                              null
                            ),
                            'Access request declined.'
                          )
                        }
                      >
                        Decline
                      </button>
                    </div>
                  )}

                  {request.status === 'approved' &&
                    request.grant_id && (
                      <button
                        className={styles.danger}
                        disabled={busy}
                        onClick={() => {
                          if (!window.confirm(
                            'Revoke this pricing access grant?'
                          )) return;

                          void mutate(
                            () => revokeGrant(request.grant_id!),
                            'Pricing access revoked.'
                          );
                        }}
                      >
                        Revoke access
                      </button>
                    )}
                </article>
              ))}

              <div className={styles.actions}>
                <button
                  className={styles.secondary}
                  disabled={busy || incomingPage === 0}
                  onClick={() =>
                    void changeRequestPage(
                      'incoming',
                      incomingPage - 1
                    )
                  }
                >
                  Previous
                </button>

                <button
                  className={styles.secondary}
                  disabled={busy || snapshot.incoming.length < 50}
                  onClick={() =>
                    void changeRequestPage(
                      'incoming',
                      incomingPage + 1
                    )
                  }
                >
                  Next
                </button>
              </div>
            </section>
          )}

          {(!card || tab === 'outgoing') && (
            <section className={styles.panel}>
              <h2>Requested rate cards</h2>

              {snapshot.outgoing.length === 0 && (
                <p className={styles.notice}>
                  You have no outgoing requests on this page.
                </p>
              )}

              {snapshot.outgoing.map((request) => (
                <article
                  key={request.request_id}
                  className={styles.card}
                >
                  <div className={styles.row}>
                    <h3>@{request.target_handle}</h3>
                    <span className={styles.tag}>
                      {request.status}
                    </span>
                  </div>

                  <p>{request.message}</p>

                  {request.expires_at && (
                    <p className={styles.meta}>
                      Expires{' '}
                      {new Date(
                        request.expires_at
                      ).toLocaleString()}
                    </p>
                  )}

                  <div className={styles.actions}>
                    {request.target_handle && (
                      <Link
                        className={styles.secondary}
                        href={`/u/${encodeURIComponent(
                          request.target_handle
                        )}`}
                      >
                        View professional profile
                      </Link>
                    )}

                    {request.status === 'pending' && (
                      <button
                        className={styles.secondary}
                        disabled={busy}
                        onClick={() =>
                          void mutate(
                            () => cancelRequest(request),
                            'Access request cancelled.'
                          )
                        }
                      >
                        Cancel request
                      </button>
                    )}
                  </div>
                </article>
              ))}

              <div className={styles.actions}>
                <button
                  className={styles.secondary}
                  disabled={busy || outgoingPage === 0}
                  onClick={() =>
                    void changeRequestPage(
                      'outgoing',
                      outgoingPage - 1
                    )
                  }
                >
                  Previous
                </button>

                <button
                  className={styles.secondary}
                  disabled={busy || snapshot.outgoing.length < 50}
                  onClick={() =>
                    void changeRequestPage(
                      'outgoing',
                      outgoingPage + 1
                    )
                  }
                >
                  Next
                </button>
              </div>
            </section>
          )}

          {card && tab === 'preview' && (
            <section className={styles.panel}>
              <h2>Owner preview</h2>

              <p className={styles.notice}>
                This private preview contains your own prices.
                It is not a simulation of visitor permissions.
              </p>

              <h2>{card.title}</h2>
              <p>{card.introduction}</p>

              <h3>Professional services</h3>

              {activeServices.map((service) => (
                <article
                  className={styles.card}
                  key={service.id}
                >
                  <div className={styles.row}>
                    <h3>{service.name}</h3>

                    <span className={styles.price}>
                      {formatPrice(
                        service.amount,
                        service.pricing_model,
                        currency
                      )}
                    </span>
                  </div>

                  <span className={styles.meta}>
                    {service.billing_unit}
                  </span>

                  <p>{service.description}</p>

                  {service.commercial_terms && (
                    <p>{service.commercial_terms}</p>
                  )}
                </article>
              ))}

              <h3>Commercial packages</h3>

              {activePackages.map((item) => (
                <article
                  className={styles.card}
                  key={item.id}
                >
                  <div className={styles.row}>
                    <h3>{item.name}</h3>

                    <span className={styles.price}>
                      {formatPrice(
                        item.amount,
                        item.pricing_model,
                        currency
                      )}
                    </span>
                  </div>

                  <p>{item.description}</p>

                  {item.items.map((entry) => (
                    <p key={entry.service_id}>
                      {entry.quantity} x {entry.service_name}
                      {entry.notes ? ` - ${entry.notes}` : ''}
                    </p>
                  ))}

                  {item.commercial_terms && (
                    <p>{item.commercial_terms}</p>
                  )}
                </article>
              ))}

              {card.commercial_terms && (
                <>
                  <h3>Commercial terms</h3>
                  <p>{card.commercial_terms}</p>
                </>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}
