'use client';

import {
  useState,
  type ReactNode,
} from 'react';

import styles from './SocialProfile.module.css';

type Tab =
  | 'studio'
  | 'portfolio'
  | 'platforms'
  | 'rates'
  | 'overview';

type Props = Record<Tab, ReactNode>;

const tabs: {
  key: Tab;
  label: string;
}[] = [
  { key: 'studio', label: 'Posts' },
  { key: 'portfolio', label: 'Portfolio' },
  { key: 'rates', label: 'Rate card' },
  { key: 'overview', label: 'About' },
];

export default function ProfileContentTabs(
  props: Props
) {
  const [active, setActive] =
    useState<Tab>('studio');

  return (
    <div className={styles.contentTabs}>
      <nav
        className={styles.tabBar}
        aria-label="Professional profile sections"
      >
        {tabs.map((tab) => (
          <button
            type="button"
            key={tab.key}
            aria-pressed={active === tab.key}
            className={
              active === tab.key
                ? styles.activeTab
                : styles.tab
            }
            onClick={() => setActive(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <div
        key={active}
        className={styles.tabContent}
        aria-label={
          tabs.find((tab) =>
            tab.key === active
          )?.label
        }
      >
        {props[active]}
        {active === 'overview' && props.platforms}
      </div>
    </div>
  );
}
