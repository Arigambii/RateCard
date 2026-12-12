'use client';

import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import {
  captureMediaSession,
  assertMediaSession,
  resolvePublicMediaUrls,
} from '../lib/publicMediaResolver';

type Props = {
  handle: string;
};

type PortfolioMedia = {
  id: string;
  storage_path: string;
  alt_text: string | null;
  caption: string | null;
  sort_order: number;
};

type PublicProject = {
  project_id: string;
  title: string;
  description: string | null;
  client_name: string | null;
  project_url: string | null;
  start_date: string | null;
  end_date: string | null;
  featured: boolean;
  published_at: string;
  media: PortfolioMedia[];
};

type GalleryImage = PortfolioMedia & {
  signedUrl: string | null;
};

type GalleryProject = Omit<PublicProject, 'media'> & {
  media: GalleryImage[];
};

type SelectedImage = {
  projectId: string;
  imageId: string;
};

const BUCKET = 'portfolio-media';


const REFRESH_INTERVAL = 240000;

export default function PublicPortfolio({
  handle,
}: Props) {
  const [projects, setProjects] =
    useState<GalleryProject[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedImage, setSelectedImage] =
    useState<SelectedImage | null>(null);

  const [refreshKey, setRefreshKey] =
    useState(0);

  // ==================================================
  // RETRIEVE PUBLISHED PORTFOLIO PROJECTS
  // ==================================================

  useEffect(() => {
    let mounted = true;
    let requestInProgress = false;

    async function loadPortfolio(
      initialLoad = false
    ) {
      if (requestInProgress) return;

      requestInProgress = true;

      if (initialLoad) {
        setLoading(true);
        setProjects([]);
        setSelectedImage(null);
      }

      setError('');

      try {
        const session = await captureMediaSession();

        const { data, error } = await supabase.rpc(
          'get_public_portfolio',
          {
            p_handle: handle,
          }
        );

        if (error) throw error;

        await assertMediaSession(session);

        if (!mounted) return;

        if (!Array.isArray(data)) {
          throw new Error('Invalid portfolio response.');
        }

        const records = data as PublicProject[];

        function validPath(
          project: PublicProject,
          image: PortfolioMedia,
        ): boolean {
          if (typeof image.storage_path !== 'string') {
            return false;
          }

          const parts = image.storage_path.split('/');

          return parts.length === 3 &&
            parts.every(part => Boolean(part)) &&
            parts[1] === project.project_id;
        }

        const paths = records.flatMap(project =>
          (Array.isArray(project.media) ? project.media : [])
            .filter(image => validPath(project, image))
            .map(image => image.storage_path)
        );

        const urls = await resolvePublicMediaUrls(
          BUCKET,
          paths,
          session,
        );

        await assertMediaSession(session);

        const galleryProjects: GalleryProject[] =
          records.map(project => ({
            ...project,
            media: (
              Array.isArray(project.media) ? project.media : []
            ).map(image => ({
              ...image,
              signedUrl: validPath(project, image)
                ? urls.get(image.storage_path) ?? null
                : null,
            })),
          }));

        if (!mounted) return;

        setProjects(galleryProjects);

        // Close the image viewer if the corresponding
        // project or image is no longer publicly available.

        setSelectedImage((previous) => {
          if (!previous) return null;

          const project = galleryProjects.find(
            (item) =>
              item.project_id === previous.projectId
          );

          const image = project?.media.find(
            (item) =>
              item.id === previous.imageId
          );

          return image?.signedUrl
            ? previous
            : null;
        });

      } catch {
        if (mounted) {
          setProjects([]);
          setSelectedImage(null);

          setError(
            'The professional portfolio could not be loaded.'
          );
        }

      } finally {
        requestInProgress = false;

        if (mounted) {
          setLoading(false);
        }
      }
    }

    void loadPortfolio(true);

    // Refresh signed URLs before they expire.
    // This also rechecks project publication status.

    const interval = window.setInterval(() => {
      void loadPortfolio();
    }, REFRESH_INTERVAL);

    // Revalidate when the visitor returns to the page.

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        void loadPortfolio();
      }
    }

    document.addEventListener(
      'visibilitychange',
      handleVisibilityChange
    );

    return () => {
      mounted = false;

      window.clearInterval(interval);

      document.removeEventListener(
        'visibilitychange',
        handleVisibilityChange
      );
    };

  }, [handle, refreshKey]);

  // ==================================================
  // IMAGE VIEWER
  // ==================================================

  const activeProject = selectedImage
    ? projects.find(
        (project) =>
          project.project_id === selectedImage.projectId
      )
    : undefined;

  const activeImages =
    activeProject?.media.filter(
      (image) => Boolean(image.signedUrl)
    ) || [];

  const activeImageIndex = activeImages.findIndex(
    (image) => image.id === selectedImage?.imageId
  );

  const activeImage =
    activeImageIndex >= 0
      ? activeImages[activeImageIndex]
      : null;

  function openImage(
    projectId: string,
    imageId: string
  ) {
    setSelectedImage({
      projectId,
      imageId,
    });
  }

  function closeImage() {
    setSelectedImage(null);
  }

  function navigateImage(direction: number) {
    setSelectedImage((previous) => {
      if (!previous) return null;

      const project = projects.find(
        (item) =>
          item.project_id === previous.projectId
      );

      const images =
        project?.media.filter(
          (image) => Boolean(image.signedUrl)
        ) || [];

      if (images.length === 0) {
        return null;
      }

      const currentIndex = images.findIndex(
        (image) =>
          image.id === previous.imageId
      );

      if (currentIndex < 0) {
        return null;
      }

      const nextIndex =
        (
          currentIndex +
          direction +
          images.length
        ) % images.length;

      return {
        projectId: previous.projectId,
        imageId: images[nextIndex].id,
      };
    });
  }

  // Keyboard controls for the image viewer.

  useEffect(() => {
    if (!selectedImage) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setSelectedImage(null);
      }

      if (
        event.key === 'ArrowLeft' ||
        event.key === 'ArrowRight'
      ) {
        event.preventDefault();

        const direction =
          event.key === 'ArrowLeft' ? -1 : 1;

        setSelectedImage((previous) => {
          if (!previous) return null;

          const project = projects.find(
            (item) =>
              item.project_id === previous.projectId
          );

          const images =
            project?.media.filter(
              (image) => Boolean(image.signedUrl)
            ) || [];

          if (images.length === 0) {
            return null;
          }

          const currentIndex = images.findIndex(
            (image) =>
              image.id === previous.imageId
          );

          if (currentIndex < 0) {
            return null;
          }

          const nextIndex =
            (
              currentIndex +
              direction +
              images.length
            ) % images.length;

          return {
            projectId: previous.projectId,
            imageId: images[nextIndex].id,
          };
        });
      }
    }

    const previousOverflow =
      document.body.style.overflow;

    document.body.style.overflow = 'hidden';

    document.addEventListener(
      'keydown',
      handleKeyDown
    );

    return () => {
      document.body.style.overflow =
        previousOverflow;

      document.removeEventListener(
        'keydown',
        handleKeyDown
      );
    };

  }, [selectedImage, projects]);

  // ==================================================
  // IMAGE ERROR HANDLING
  // ==================================================

  function markImageUnavailable(
    projectId: string,
    imageId: string
  ) {
    setProjects((previous) =>
      previous.map((project) =>
        project.project_id === projectId
          ? {
              ...project,
              media: project.media.map((image) =>
                image.id === imageId
                  ? {
                      ...image,
                      signedUrl: null,
                    }
                  : image
              ),
            }
          : project
      )
    );

    setSelectedImage((previous) =>
      previous?.projectId === projectId &&
      previous?.imageId === imageId
        ? null
        : previous
    );
  }

  // ==================================================
  // DISPLAY HELPERS
  // ==================================================

  function formatDate(
    value: string | null
  ): string {
    if (!value) return '';

    const date = new Date(
      `${value}T00:00:00`
    );

    if (Number.isNaN(date.getTime())) {
      return '';
    }

    return date.toLocaleDateString('en-ZA', {
      month: 'short',
      year: 'numeric',
    });
  }

  function formatProjectPeriod(
    startDate: string | null,
    endDate: string | null
  ): string {
    const start = formatDate(startDate);
    const end = formatDate(endDate);

    if (start && end) {
      return `${start} — ${end}`;
    }

    if (start) return `From ${start}`;
    if (end) return `Completed ${end}`;

    return '';
  }

  function getSafeProjectUrl(
    value: string | null
  ): string | null {
    if (!value) return null;

    try {
      const url = new URL(value);

      if (
        url.protocol !== 'http:' &&
        url.protocol !== 'https:'
      ) {
        return null;
      }

      return url.href;

    } catch {
      return null;
    }
  }

  // ==================================================
  // LOADING STATE
  // ==================================================

  if (loading) {
    return (
      <section style={styles.container}>

        <h2 style={styles.sectionHeading}>
          Portfolio
        </h2>

        <p style={styles.description}>
          Loading professional work...
        </p>

      </section>
    );
  }

  // ==================================================
  // ERROR STATE
  // ==================================================

  if (error) {
    return (
      <section style={styles.container}>

        <h2 style={styles.sectionHeading}>
          Portfolio
        </h2>

        <p role="alert" style={styles.error}>
          {error}
        </p>

        <button
          type="button"
          onClick={() =>
            setRefreshKey(
              (previous) => previous + 1
            )
          }
          style={styles.secondaryButton}
        >
          Try again
        </button>

      </section>
    );
  }

  // ==================================================
  // PUBLIC PORTFOLIO
  // ==================================================

  return (
    <section style={styles.container}>

      <div style={styles.sectionHeader}>

        <div>

          <h2 style={styles.sectionHeading}>
            Portfolio
          </h2>

          <p style={styles.description}>
            Selected professional work and projects.
          </p>

        </div>

        <span style={styles.projectCount}>
          {projects.length}{' '}
          {projects.length === 1
            ? 'project'
            : 'projects'}
        </span>

      </div>

      {projects.length === 0 ? (
        <div style={styles.emptyCard}>

          <h3 style={styles.emptyHeading}>
            Work speaks for itself.
          </h3>

          <p style={styles.description}>
            No published portfolio projects yet.
          </p>

        </div>
      ) : (
        <div style={styles.projectList}>

          {projects.map((project) => {
            const externalUrl =
              getSafeProjectUrl(
                project.project_url
              );

            const period = formatProjectPeriod(
              project.start_date,
              project.end_date
            );

            return (
              <article
                key={project.project_id}
                style={styles.projectCard}
              >

                {/* Project details */}

                <div style={styles.projectBody}>

                  {project.featured && (
                    <span style={styles.featured}>
                      Featured project
                    </span>
                  )}

                  <h3 style={styles.projectTitle}>
                    {project.title}
                  </h3>

                  {project.client_name && (
                    <p style={styles.clientName}>
                      Client: {project.client_name}
                    </p>
                  )}

                  {period && (
                    <p style={styles.period}>
                      {period}
                    </p>
                  )}

                  {project.description && (
                    <p style={styles.projectDescription}>
                      {project.description}
                    </p>
                  )}

                </div>

                {/* Professional image gallery */}

                {project.media.length > 0 && (
                  <div style={styles.gallery}>

                    {project.media.map((image) => (
                      <figure
                        key={image.id}
                        style={styles.imageCard}
                      >

                        {image.signedUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              openImage(
                                project.project_id,
                                image.id
                              )
                            }
                            aria-label={
                              image.alt_text
                                ? `View ${image.alt_text}`
                                : 'Expand portfolio image'
                            }
                            style={styles.imageButton}
                          >

                            <img
                              src={image.signedUrl}
                              alt={image.alt_text || ''}
                              loading="lazy"
                              onError={() =>
                                markImageUnavailable(
                                  project.project_id,
                                  image.id
                                )
                              }
                              style={styles.galleryImage}
                            />

                            <span style={styles.expandLabel}>
                              Expand image
                            </span>

                          </button>
                        ) : (
                          <div style={styles.imageUnavailable}>
                            Image unavailable
                          </div>
                        )}

                        {image.caption && (
                          <figcaption
                            style={styles.imageCaption}
                          >
                            {image.caption}
                          </figcaption>
                        )}

                      </figure>
                    ))}

                  </div>
                )}

                {/* External professional work */}

                {externalUrl && (
                  <div style={styles.projectFooter}>

                    <a
                      href={externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={styles.externalButton}
                    >
                      View external project ↗
                    </a>

                  </div>
                )}

              </article>
            );
          })}

        </div>
      )}

      {/* Expanded image viewer */}

      {activeImage &&
        activeImage.signedUrl &&
        activeProject && (
          <div
            role="presentation"
            style={styles.overlay}
            onClick={closeImage}
          >

            <div
              role="dialog"
              aria-modal="true"
              aria-label="Portfolio image viewer"
              style={styles.viewer}
              onClick={(event) =>
                event.stopPropagation()
              }
            >

              <div style={styles.viewerHeader}>

                <div>

                  <p style={styles.viewerTitle}>
                    {activeProject.title}
                  </p>

                  <p style={styles.viewerCounter}>
                    {activeImageIndex + 1} of{' '}
                    {activeImages.length}
                  </p>

                </div>

                <button
                  type="button"
                  onClick={closeImage}
                  autoFocus
                  style={styles.viewerButton}
                >
                  Close
                </button>

              </div>

              <div style={styles.viewerImageContainer}>

                <img
                  src={activeImage.signedUrl}
                  alt={activeImage.alt_text || ''}
                  style={styles.viewerImage}
                  onError={() =>
                    markImageUnavailable(
                      activeProject.project_id,
                      activeImage.id
                    )
                  }
                />

              </div>

              {activeImage.caption && (
                <p style={styles.viewerCaption}>
                  {activeImage.caption}
                </p>
              )}

              {activeImages.length > 1 && (
                <div style={styles.viewerNavigation}>

                  <button
                    type="button"
                    onClick={() =>
                      navigateImage(-1)
                    }
                    style={styles.viewerButton}
                  >
                    ← Previous
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      navigateImage(1)
                    }
                    style={styles.viewerButton}
                  >
                    Next →
                  </button>

                </div>
              )}

            </div>

          </div>
        )}

    </section>
  );
}

// ==================================================
// COMPONENT STYLES
// ==================================================

const styles = {
  container: {
    backgroundColor: '#ffffff',
    border: '1px solid #d3d8d0',
    borderRadius: '16px',
    padding: '28px',
    marginTop: '20px',
    color: '#18241e',
  },
  sectionHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    flexWrap: 'wrap' as const,
    gap: '12px',
    marginBottom: '20px',
  },
  sectionHeading: {
    fontSize: '22px',
    fontWeight: 600,
    marginBottom: '10px',
  },
  description: {
    fontSize: '14px',
    lineHeight: '1.7',
    color: '#526258',
  },
  projectCount: {
    fontSize: '12px',
    color: '#526258',
    backgroundColor: '#edf2ed',
    borderRadius: '20px',
    padding: '7px 12px',
  },
  projectList: {
    display: 'flex',
    flexDirection: 'column' as const,
    gap: '24px',
  },
  projectCard: {
    border: '1px solid #d3d8d0',
    borderRadius: '14px',
    overflow: 'hidden',
    backgroundColor: '#ffffff',
    minWidth: 0,
  },
  projectBody: {
    padding: '24px',
  },
  featured: {
    display: 'inline-block',
    backgroundColor: '#edf2ed',
    color: '#183e2e',
    borderRadius: '20px',
    padding: '7px 12px',
    fontSize: '11px',
    fontWeight: 600,
    marginBottom: '14px',
  },
  projectTitle: {
    color: '#18241e',
    fontSize: '25px',
    fontWeight: 600,
    lineHeight: '1.3',
    marginBottom: '12px',
    overflowWrap: 'anywhere' as const,
  },
  clientName: {
    color: '#183e2e',
    fontSize: '14px',
    fontWeight: 500,
    marginBottom: '8px',
    overflowWrap: 'anywhere' as const,
  },
  period: {
    color: '#858d88',
    fontSize: '12px',
    marginBottom: '18px',
  },
  projectDescription: {
    fontSize: '15px',
    lineHeight: '1.8',
    color: '#526258',
    whiteSpace: 'pre-wrap' as const,
    overflowWrap: 'anywhere' as const,
  },
  gallery: {
    display: 'grid',
    gridTemplateColumns:
      'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
    gap: '14px',
    padding: '0 24px 24px',
  },
  imageCard: {
    margin: 0,
    backgroundColor: '#fafaf7',
    border: '1px solid #e3e8e2',
    borderRadius: '10px',
    overflow: 'hidden',
    minWidth: 0,
  },
  imageButton: {
    display: 'block',
    position: 'relative' as const,
    padding: 0,
    border: 'none',
    width: '100%',
    cursor: 'zoom-in',
    backgroundColor: '#edf2ed',
  },
  galleryImage: {
    display: 'block',
    width: '100%',
    height: '260px',
    objectFit: 'cover' as const,
  },
  expandLabel: {
    position: 'absolute' as const,
    bottom: '12px',
    right: '12px',
    backgroundColor: 'rgba(0,0,0,0.65)',
    color: '#ffffff',
    borderRadius: '6px',
    padding: '6px 10px',
    fontSize: '11px',
  },
  imageUnavailable: {
    height: '260px',
    backgroundColor: '#edf2ed',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#526258',
    fontSize: '13px',
  },
  imageCaption: {
    fontSize: '13px',
    lineHeight: '1.7',
    color: '#526258',
    padding: '14px',
    whiteSpace: 'pre-wrap' as const,
    overflowWrap: 'anywhere' as const,
  },
  projectFooter: {
    borderTop: '1px solid #e3e8e2',
    padding: '18px 24px',
  },
  externalButton: {
    display: 'inline-block',
    border: '1px solid #183e2e',
    backgroundColor: '#ffffff',
    color: '#183e2e',
    textDecoration: 'none',
    fontSize: '13px',
    fontWeight: 600,
    borderRadius: '8px',
    padding: '11px 16px',
  },
  emptyCard: {
    border: '1px dashed #d3d8d0',
    backgroundColor: '#fafaf7',
    borderRadius: '12px',
    padding: '36px 24px',
    textAlign: 'center' as const,
  },
  emptyHeading: {
    fontSize: '20px',
    fontWeight: 600,
    marginBottom: '12px',
  },
  secondaryButton: {
    backgroundColor: '#ffffff',
    color: '#183e2e',
    border: '1px solid #183e2e',
    borderRadius: '8px',
    padding: '10px 15px',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer',
    marginTop: '14px',
  },
  error: {
    fontSize: '14px',
    color: '#b91c1c',
    lineHeight: '1.7',
  },
  overlay: {
    position: 'fixed' as const,
    inset: 0,
    zIndex: 1000,
    backgroundColor: 'rgba(0,0,0,0.92)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '16px',
    overflowY: 'auto' as const,
  },
  viewer: {
    width: '100%',
    maxWidth: '1100px',
    maxHeight: '95vh',
    overflowY: 'auto' as const,
    backgroundColor: '#111713',
    border: '1px solid #39463e',
    borderRadius: '14px',
    padding: '20px',
    color: '#ffffff',
  },
  viewerHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '16px',
    marginBottom: '18px',
  },
  viewerTitle: {
    fontSize: '16px',
    fontWeight: 600,
    overflowWrap: 'anywhere' as const,
  },
  viewerCounter: {
    fontSize: '12px',
    color: '#c4cec7',
    marginTop: '6px',
  },
  viewerImageContainer: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#080b09',
    borderRadius: '8px',
    overflow: 'hidden',
  },
  viewerImage: {
    display: 'block',
    maxWidth: '100%',
    maxHeight: '65vh',
    objectFit: 'contain' as const,
  },
  viewerCaption: {
    fontSize: '14px',
    lineHeight: '1.7',
    color: '#dce7df',
    textAlign: 'center' as const,
    marginTop: '18px',
    whiteSpace: 'pre-wrap' as const,
    overflowWrap: 'anywhere' as const,
  },
  viewerButton: {
    backgroundColor: '#25352b',
    color: '#ffffff',
    border: '1px solid #526258',
    borderRadius: '8px',
    padding: '10px 15px',
    fontSize: '13px',
    fontWeight: 600,
    cursor: 'pointer',
  },
  viewerNavigation: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    marginTop: '20px',
  },
};