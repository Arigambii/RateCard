'use client';

import { useState } from 'react';

import ProjectsWorkspace from './ProjectsWorkspace';
import CreatorCampaignWorkspace from './CreatorCampaignWorkspace';

import styles from './portfolio.module.css';

type PortfolioTab = 'projects' | 'campaigns';

export default function PortfolioPage() {
  const [tab, setTab] =
    useState<PortfolioTab>('projects');

  return (
    <div className={styles.container}>
      <nav
        className={styles.tabs}
        aria-label="Portfolio sections"
      >
        <button
          type="button"
          aria-pressed={tab === 'projects'}
          className={
            tab === 'projects' ? styles.activeTab : ''
          }
          onClick={() => setTab('projects')}
        >
          Projects
        </button>

        <button
          type="button"
          aria-pressed={tab === 'campaigns'}
          className={
            tab === 'campaigns' ? styles.activeTab : ''
          }
          onClick={() => setTab('campaigns')}
        >
          Campaigns
        </button>
      </nav>

      {tab === 'projects'
        ? <ProjectsWorkspace />
        : <CreatorCampaignWorkspace />}
    </div>
  );
}
