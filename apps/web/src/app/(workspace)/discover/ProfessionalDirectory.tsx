'use client';

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';

import Link from 'next/link';
import VerificationBadge from '../../../components/VerificationBadge';

import {
  availabilityLabel,
  discoverProfessionals,
  discoveryError,
  DISCOVERY_PAGE_SIZE,
  initials,
  listDiscoveryCategories,
  type DiscoveryCategory,
  type Professional,
} from '../../../lib/discover';

import styles from './discover.module.css';

type Search = {
  query: string;
  categoryId: string | null;
  offset: number;
  revision: number;
};

function ProfileAvatar({
  person,
}: {
  person: Professional;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <div className={styles.avatar}>
      {person.avatar_url && !failed ? (
        // Signed private-storage URLs use the native image
        // element to avoid a shared optimization cache.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={person.avatar_url}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <span>{initials(person.display_name)}</span>
      )}
    </div>
  );
}

export default function DiscoverPage() {
  const [query, setQuery] = useState('');

  const [categories, setCategories] =
    useState<DiscoveryCategory[]>([]);

  const [people, setPeople] =
    useState<Professional[]>([]);

  const [search, setSearch] = useState<Search>({
    query: '',
    categoryId: null,
    offset: 0,
    revision: 0,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [categoryError, setCategoryError] =
    useState('');

  const generation = useRef(0);

  useEffect(() => {
    let active = true;

    listDiscoveryCategories()
      .then((records) => {
        if (active) setCategories(records);
      })
      .catch(() => {
        if (active) {
          setCategoryError(
            'Category filters are temporarily unavailable.'
          );
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;

    const current = ++generation.current;

    const timer = window.setTimeout(() => {
      setLoading(true);
      setError('');
      setPeople([]);

      discoverProfessionals(
        search.query,
        search.categoryId,
        search.offset
      )
        .then((records) => {
          if (
            active &&
            current === generation.current
          ) {
            setPeople(records);
          }
        })
        .catch((failure: unknown) => {
          if (
            active &&
            current === generation.current
          ) {
            setPeople([]);
            setError(discoveryError(failure));
          }
        })
        .finally(() => {
          if (
            active &&
            current === generation.current
          ) {
            setLoading(false);
          }
        });
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [search]);

  function submitSearch(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    setSearch((old) => ({
      ...old,
      query: query.trim(),
      offset: 0,
      revision: old.revision + 1,
    }));
  }

  function selectCategory(categoryId: string | null) {
    setSearch((old) => ({
      ...old,
      categoryId,
      offset: 0,
      revision: old.revision + 1,
    }));
  }

  function changePage(offset: number) {
    setSearch((old) => ({
      ...old,
      offset,
      revision: old.revision + 1,
    }));

    window.scrollTo({
      top: 0,
      behavior: 'smooth',
    });
  }

  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <div className={styles.eyebrow}>
          THE CREATIVE ECOSYSTEM
        </div>

        <h1>Discover talent.</h1>

        <p>
          Find remarkable people, explore different
          professions and discover your next collaboration.
        </p>

        <form
          className={styles.search}
          onSubmit={submitSearch}
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            aria-hidden="true"
          >
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 5 5" />
          </svg>

          <input
            aria-label="Search professionals"
            value={query}
            maxLength={100}
            onChange={(event) =>
              setQuery(event.target.value)
            }
            placeholder="Search people, usernames, professions..."
          />

          <button type="submit">
            Search
          </button>
        </form>
      </header>

      <div className={styles.filterRow}>
        <button
          type="button"
          className={
            search.categoryId === null
              ? styles.activeFilter
              : styles.filter
          }
          onClick={() => selectCategory(null)}
        >
          Everyone
        </button>

        <label className={styles.selectLabel}>
          Explore by profession or industry

          <select
            className={styles.select}
            value={search.categoryId ?? ''}
            onChange={(event) =>
              selectCategory(event.target.value || null)
            }
          >
            <option value="">All categories</option>

            {categories.map((category) => (
              <option
                key={category.id}
                value={category.id}
              >
                {category.name}
                {' - '}
                {category.kind}
              </option>
            ))}
          </select>
        </label>

        {(search.query || search.categoryId) && (
          <button
            type="button"
            className={styles.filter}
            onClick={() => {
              setQuery('');

              setSearch((old) => ({
                query: '',
                categoryId: null,
                offset: 0,
                revision: old.revision + 1,
              }));
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      {categoryError && (
        <p className={styles.meta}>
          {categoryError}
        </p>
      )}

      <div className={styles.sectionHeading}>
        <div>
          <h2>
            {search.query
              ? `Results for "${search.query}"`
              : 'Explore professionals'}
          </h2>

          <p>
            Discover talent across different disciplines.
          </p>
        </div>

        <button
          className={styles.filter}
          type="button"
          onClick={() =>
            setSearch((old) => ({
              ...old,
              revision: old.revision + 1,
            }))
          }
        >
          Refresh
        </button>
      </div>

      {loading && (
        <p role="status" className={styles.empty}>
          Discovering professionals...
        </p>
      )}

      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}

      {!loading && !error && people.length === 0 && (
        <section className={styles.empty}>
          <h3>No professionals found.</h3>

          <p>
            Try another name, username or profession.
            Only published public profiles are discoverable.
          </p>
        </section>
      )}

      {!loading && !error && (
        <div className={styles.grid}>
          {people.map((person) => (
            <Link
              key={person.identity_id}
              href={`/u/${encodeURIComponent(person.handle)}?from=discover`}
              className={styles.personCard}
            >
              <div className={styles.cardTop}>
                <ProfileAvatar
                  key={person.avatar_url ?? person.identity_id}
                  person={person}
                />

                <span className={styles.arrow}>
                  {'\u2197'}
                </span>
              </div>

              <div>
                <div className={styles.verifiedName}>
                  <h3>{person.display_name}</h3>
                  <VerificationBadge tier={person.verification_tier} />
                </div>

                <div className={styles.username}>
                  @{person.handle}
                </div>
              </div>

              {person.headline && (
                <p className={styles.headline}>
                  {person.headline}
                </p>
              )}

              {(person.city || person.country_code) && (
                <p className={styles.meta}>
                  {[
                    person.city,
                    person.country_code,
                  ].filter(Boolean).join(', ')}
                </p>
              )}

              <div className={styles.categories}>
                {person.categories.slice(0, 4).map(
                  (category) => (
                    <span key={category.id}>
                      {category.name}
                    </span>
                  )
                )}
              </div>

              <div className={styles.cardFooter}>
                <span>
                  {availabilityLabel(person.availability) ??
                    'Professional profile'}
                </span>

                <strong>View profile</strong>
              </div>
            </Link>
          ))}
        </div>
      )}

      {!loading && !error && (
        <div className={styles.pagination}>
          <button
            className={styles.filter}
            disabled={search.offset === 0}
            onClick={() =>
              changePage(
                Math.max(
                  0,
                  search.offset - DISCOVERY_PAGE_SIZE
                )
              )
            }
          >
            Previous
          </button>

          <span className={styles.meta}>
            Page {Math.floor(
              search.offset / DISCOVERY_PAGE_SIZE
            ) + 1}
          </span>

          <button
            className={styles.filter}
            disabled={
              people.length < DISCOVERY_PAGE_SIZE ||
              search.offset + DISCOVERY_PAGE_SIZE > 10000
            }
            onClick={() =>
              changePage(
                search.offset + DISCOVERY_PAGE_SIZE
              )
            }
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
