'use client';

import {
  useState,
  type ReactNode,
} from 'react';

import styles from './SocialProfile.module.css';

export type ProfileTab =
  | 'studio'
  | 'campaigns'
  | 'portfolio'
  | 'rates';

type Props = {
  studio: ReactNode;
  campaigns?: ReactNode;
  portfolio: ReactNode;
  rates: ReactNode;
  overview: ReactNode;
  platforms: ReactNode;
  activeTab?: ProfileTab;
  onTabChange?: (tab: ProfileTab) => void;
};

export default function ProfileContentTabs(props: Props) {
  const [localTab, setLocalTab] =
    useState<ProfileTab>('studio');

  const tabs: { key: ProfileTab; label: string }[] = [
    { key: 'studio', label: 'Posts' },
    ...(props.campaigns
      ? [{ key: 'campaigns' as const, label: 'Campaigns' }]
      : []),
    { key: 'portfolio', label: 'Portfolio' },
    { key: 'rates', label: 'Rate card' },
  ];

  const requested = props.activeTab ?? localTab;

  const active = tabs.some(tab => tab.key === requested)
    ? requested
    : 'studio';

  function select(tab: ProfileTab) {
    if (props.onTabChange) {
      props.onTabChange(tab);
    } else {
      setLocalTab(tab);
    }
  }

  return (
    <div className={styles.contentTabs}>
      <nav
        className={styles.tabBar}
        aria-label="Professional profile sections"
      >
        {tabs.map(tab => (
          <button
            type="button"
            key={tab.key}
            aria-pressed={active === tab.key}
            className={
              active === tab.key
                ? styles.activeTab
                : styles.tab
            }
            onClick={() => select(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <div
        key={active}
        className={styles.tabContent}
        aria-label={
          tabs.find(tab => tab.key === active)?.label
        }
      >
        {props[active]}

        {active === 'portfolio' && (
          <details style={{ marginTop: 16 }}>
            <summary
              style={{
                cursor: 'pointer',
                fontSize: 13,
                color: '#236344',
              }}
            >
              Professional details
            </summary>

            {props.overview}
            {props.platforms}
          </details>
        )}
      </div>
    </div>
  );
}