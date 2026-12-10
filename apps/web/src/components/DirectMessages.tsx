'use client';

import ReportLink from './ReportLink';


import {
  useEffect,
  useRef,
  useState,
} from 'react';

import Link from 'next/link';

import { supabase } from '../lib/supabase';

import VerificationBadge from './VerificationBadge';

import {
  getConversations,
  findConversation,
  resolveParticipant,
  getMessages,
  sendMessage,
  respondToRequest,
  markMessagesRead,
  assertMessageSession,
  announceMessageChange,
  messageError,
  CONVERSATION_PAGE_SIZE,
  MESSAGE_PAGE_SIZE,
  type Conversation,
  type ConversationView,
  type Participant,
  type DirectMessage,
} from '../lib/directMessaging';

import styles from './DirectMessages.module.css';

const views: {
  value: ConversationView;
  label: string;
}[] = [
  { value: 'inbox', label: 'Inbox' },
  { value: 'requests', label: 'Requests' },
  { value: 'sent', label: 'Sent' },
];

function Avatar({
  participant,
}: {
  participant: Participant;
}) {
  return (
    <div className={styles.avatar}>
      {participant.avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={participant.avatarUrl}
          alt=""
        />
      ) : (
        participant.display_name
          .trim()
          .charAt(0)
          .toUpperCase()
      )}
    </div>
  );
}

function timeLabel(value: string) {
  return new Date(value).toLocaleTimeString(
    [],
    {
      hour: '2-digit',
      minute: '2-digit',
    }
  );
}

export default function DirectMessages({
  targetHandle,
}: {
  targetHandle?: string;
}) {

  const [viewer, setViewer] =
    useState<string | null>(null);

  const [authReady, setAuthReady] =
    useState(false);

  useEffect(() => {

    let active = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        if (!active) return;

        setViewer(session?.user.id ?? null);
        setAuthReady(true);
      }
    );

    return () => {
      active = false;
      subscription.unsubscribe();
    };

  }, []);

  if (!authReady) {
    return (
      <p className={styles.empty}>
        Loading messages...
      </p>
    );
  }

  if (!viewer) {
    return (
      <div className={styles.empty}>
        <Link href="/login">
          Sign in to access your messages.
        </Link>
      </div>
    );
  }

  return (
    <MessageWorkspace
      key={`${viewer}:${targetHandle ?? ''}`}
      viewer={viewer}
      targetHandle={targetHandle}
    />
  );
}

function MessageWorkspace({
  viewer,
  targetHandle,
}: {
  viewer: string;
  targetHandle?: string;
}) {

  const [view, setView] =
    useState<ConversationView>('inbox');

  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);

  const [conversations, setConversations] =
    useState<Conversation[]>([]);

  const [selected, setSelected] =
    useState<Conversation | null>(null);

  const [target, setTarget] =
    useState<Participant | null>(null);

  const [revision, setRevision] =
    useState(0);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState('');

  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {

    let active = true;
    let generation = 0;

    async function load() {

      const current = ++generation;

      try {

        await assertMessageSession(viewer);

        const result =
          await getConversations(
            view,
            query,
            offset
          );

        await assertMessageSession(viewer);

        if (
          !active ||
          current !== generation
        ) return;

        setConversations(result);
        setError('');

        setSelected((previous) => {

          if (!previous) return previous;

          return result.find(
            (item) =>
              item.conversation_id ===
              previous.conversation_id
          ) ?? previous;

        });

      } catch (failure) {

        if (
          active &&
          current === generation
        ) {
          setConversations([]);
          setSelected(null);
          setTarget(null);
          setError(messageError(failure));
        }

      } finally {

        if (
          active &&
          current === generation
        ) {
          setLoading(false);
        }

      }
    }

    const timer = window.setTimeout(() => {
      void load();
    }, 250);

    const interval = window.setInterval(() => {
      if (
        document.visibilityState === 'visible'
      ) {
        void load();
      }
    }, 10000);

    function visibilityChanged() {

      generation += 1;

      if (
        document.visibilityState === 'hidden'
      ) {
        setConversations([]);
        setSelected(null);
        setTarget(null);
      } else {
        void load();
      }

    }

    document.addEventListener(
      'visibilitychange',
      visibilityChanged
    );

    return () => {

      active = false;
      generation += 1;

      window.clearTimeout(timer);
      window.clearInterval(interval);

      document.removeEventListener(
        'visibilitychange',
        visibilityChanged
      );

    };

  }, [viewer, view, query, offset, revision]);

  useEffect(() => {

    if (!targetHandle) return;

    let active = true;

    async function openTarget() {

      try {

        await assertMessageSession(viewer);

        const participant =
          await resolveParticipant(targetHandle!);

        const conversation =
          await findConversation(participant);

        await assertMessageSession(viewer);

        if (
          !active ||
          document.visibilityState === 'hidden'
        ) return;

        setTarget(participant);
        setSelected(conversation);

        if (conversation) {

          setView(
            conversation.status === 'accepted'
              ? 'inbox'
              : conversation.incoming_request
                ? 'requests'
                : 'sent'
          );

        }

      } catch (failure) {
        if (active) {
          setError(messageError(failure));
        }
      }

    }

    const timer = window.setTimeout(() => {
      void openTarget();
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };

  }, [viewer, targetHandle]);

  function refreshInbox() {
    if (!mounted.current) return;

    setRevision((old) => old + 1);
    announceMessageChange();
  }

  function selectConversation(
    conversation: Conversation
  ) {
    setTarget(conversation.participant);
    setSelected(conversation);
  }

  function conversationChanged(
    conversation: Conversation
  ) {

    if (!mounted.current) return;

    setSelected(conversation);

    setView(
      conversation.status === 'accepted'
        ? 'inbox'
        : conversation.incoming_request
          ? 'requests'
          : 'sent'
    );

    setOffset(0);
    refreshInbox();

  }

  return (
    <main
      className={[
        styles.workspace,
        target ? styles.threadOpen : '',
      ].join(' ')}
    >

      <section className={styles.inbox}>

        <header className={styles.inboxHeader}>
          <h1>Messages</h1>

          <Link
            href="/discover"
            className={styles.newMessage}
            title="Find someone to message"
            aria-label="Find someone to message"
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
            >
              <path d="M12 20H4V4h12M15 3l6 6M10 14l11-11 3 3-11 11-4 1z" />
            </svg>
          </Link>
        </header>

        <div className={styles.search}>
          <input
            type="search"
            aria-label="Search conversations"
            placeholder="Search conversations"
            value={query}
            maxLength={100}
            onChange={(event) => {
              setQuery(event.target.value);
              setOffset(0);
              setConversations([]);
              setLoading(true);
            }}
          />
        </div>

        <nav
          className={styles.tabs}
          aria-label="Message filters"
        >
          {views.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={view === item.value}
              className={
                view === item.value
                  ? styles.activeTab
                  : styles.tab
              }
              onClick={() => {
                if (view === item.value) return;

                setConversations([]);
                setLoading(true);
                setOffset(0);
                setView(item.value);
              }}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        {loading && (
          <p className={styles.empty}>
            Loading conversations...
          </p>
        )}

        {!loading &&
          conversations.length === 0 &&
          !error && (
            <div className={styles.empty}>
              <p>
                {view === 'requests'
                  ? 'No new message requests.'
                  : view === 'sent'
                    ? 'No sent requests.'
                    : 'Start a conversation.'}
              </p>

              <Link href="/discover">
                Discover professionals
              </Link>
            </div>
          )}

        {conversations.map((item) => (

          <button
            type="button"
            key={item.conversation_id}
            className={
              selected?.conversation_id ===
                item.conversation_id
                ? styles.selectedConversation
                : styles.conversation
            }
            onClick={() =>
              selectConversation(item)
            }
          >

            <Avatar
              participant={item.participant}
            />

            <div className={styles.conversationText}>

              <div className={styles.name}>
                {item.participant.display_name}

                <VerificationBadge
                  tier={
                    item.participant.verification_tier
                  }
                />
              </div>

              <div className={styles.preview}>
                {item.status === 'declined'
                  ? 'Request closed'
                  : item.last_message
                    ? `${
                        item.last_message.mine
                          ? 'You: '
                          : ''
                      }${item.last_message.body}`
                    : 'Conversation'}
              </div>

            </div>

            <div className={styles.conversationMeta}>

              <small>
                {timeLabel(item.updated_at)}
              </small>

              {item.unread_count > 0 && (
                <span className={styles.unread}>
                  {item.unread_count > 99
                    ? '99+'
                    : item.unread_count}
                </span>
              )}

            </div>

          </button>

        ))}

        {(offset > 0 ||
          conversations.length ===
            CONVERSATION_PAGE_SIZE) && (

          <div className={styles.pagination}>
            <button
              type="button"
              disabled={offset === 0}
              onClick={() => {
                setOffset((old) =>
                  Math.max(
                    0,
                    old - CONVERSATION_PAGE_SIZE
                  )
                );
              }}
            >
              Previous
            </button>

            <button
              type="button"
              disabled={
                conversations.length <
                  CONVERSATION_PAGE_SIZE ||
                offset + CONVERSATION_PAGE_SIZE >
                  10000
              }
              onClick={() => {
                setOffset((old) =>
                  old + CONVERSATION_PAGE_SIZE
                );
              }}
            >
              Next
            </button>
          </div>

        )}

      </section>

      {target ? (

        <ConversationThread
          key={
            selected?.conversation_id ??
            target.identity_id
          }
          viewer={viewer}
          participant={
            selected?.participant ?? target
          }
          conversation={selected}
          onChanged={conversationChanged}
          onActivity={refreshInbox}
          onBack={() => {
            setTarget(null);
            setSelected(null);
          }}
        />

      ) : (

        <section className={styles.noConversation}>

          <svg
            width="48"
            height="48"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
          >
            <rect
              x="3" y="4"
              width="18" height="16"
              rx="3"
            />
            <path d="m3 6 9 7 9-7" />
          </svg>

          <h2>Your conversations</h2>

          <p>
            Great collaborations begin
            with a conversation.
          </p>

          <Link
            href="/discover"
            className={styles.primary}
          >
            Find professionals
          </Link>

        </section>

      )}

    </main>
  );
}

function ConversationThread({
  viewer,
  participant,
  conversation,
  onChanged,
  onActivity,
  onBack,
}: {
  viewer: string;
  participant: Participant;
  conversation: Conversation | null;
  onChanged: (item: Conversation) => void;
  onActivity: () => void;
  onBack: () => void;
}) {

  const [messages, setMessages] =
    useState<DirectMessage[]>([]);

  const [body, setBody] = useState('');

  const [busy, setBusy] =
    useState(false);

  const [loading, setLoading] =
    useState(Boolean(conversation));

  const [error, setError] =
    useState('');

  const [unavailable, setUnavailable] =
    useState(false);

  const [hasOlder, setHasOlder] =
    useState(false);

  const [revision, setRevision] =
    useState(0);

  const operation = useRef(false);
  const mounted = useRef(false);
  const generation = useRef(0);

  const history =
    useRef<HTMLDivElement>(null);

  const firstLoad = useRef(true);

  const retryMessage = useRef<{
    id: string;
    body: string;
  } | null>(null);

  const conversationId =
    conversation?.conversation_id;

  const onActivityRef = useRef(onActivity);

  useEffect(() => {
    onActivityRef.current = onActivity;
  }, [onActivity]);

  useEffect(() => {

    mounted.current = true;

    return () => {
      mounted.current = false;
      generation.current += 1;
    };

  }, []);

  useEffect(() => {

    if (!conversationId) return;

    let active = true;
    let fetching = false;

    async function load() {

      if (
        fetching ||
        operation.current ||
        document.visibilityState === 'hidden'
      ) return;

      fetching = true;

      const current = ++generation.current;

      try {

        await assertMessageSession(viewer);

        const result =
          await getMessages(conversationId!);

        await assertMessageSession(viewer);

        if (
          !active ||
          current !== generation.current
        ) return;

        const container = history.current;

        const nearBottom = container
          ? container.scrollHeight -
            container.scrollTop -
            container.clientHeight < 100
          : true;

        setMessages((previous) => {

          const newest = new Map(
            result.map((item) => [
              item.message_id,
              item,
            ])
          );

          const oldestLatest =
            result[0];

          const earlier = oldestLatest
            ? previous.filter(
                (item) =>
                  item.created_at <
                    oldestLatest.created_at &&
                  !newest.has(item.message_id)
              )
            : [];

          return [
            ...earlier,
            ...result,
          ];

        });

        if (firstLoad.current) {
          setHasOlder(
            result.length === MESSAGE_PAGE_SIZE
          );
        }

        setUnavailable(false);
        setError('');
        setLoading(false);

        if (
          nearBottom ||
          firstLoad.current
        ) {
          window.requestAnimationFrame(() => {
            if (history.current) {
              history.current.scrollTop =
                history.current.scrollHeight;
            }
          });
        }

        firstLoad.current = false;

        const latest = result.at(-1);

        if (
          latest &&
          document.hasFocus() &&
          result.some(
            (item) =>
              !item.mine && !item.read_at
          )
        ) {

          await assertMessageSession(viewer);

          if (
            !active ||
            current !== generation.current
          ) return;

          await markMessagesRead(
            conversationId!,
            latest.message_id
          );

          if (
            active &&
            current === generation.current
          ) {
            onActivityRef.current();
          }

        }

      } catch (failure) {

        if (
          active &&
          current === generation.current
        ) {

          setMessages([]);
          setUnavailable(true);
          setError(messageError(failure));
          setLoading(false);

        }

      } finally {
        fetching = false;
      }

    }

    const timer = window.setTimeout(() => {
      void load();
    }, 0);

    const interval = window.setInterval(() => {
      void load();
    }, 4000);

    function visibilityChanged() {

      if (
        document.visibilityState === 'hidden'
      ) {
        generation.current += 1;
        setMessages([]);
        firstLoad.current = true;
      } else {
        void load();
      }

    }

    document.addEventListener(
      'visibilitychange',
      visibilityChanged
    );

    return () => {

      active = false;
      generation.current += 1;

      window.clearTimeout(timer);
      window.clearInterval(interval);

      document.removeEventListener(
        'visibilitychange',
        visibilityChanged
      );

    };

  }, [viewer, conversationId, revision]);

  async function loadOlder() {

    if (
      !conversationId ||
      !messages.length ||
      operation.current
    ) return;

    operation.current = true;
    setBusy(true);

    const current = ++generation.current;

    try {

      await assertMessageSession(viewer);

      const result = await getMessages(
        conversationId,
        messages[0]
      );

      await assertMessageSession(viewer);

      if (
        !mounted.current ||
        current !== generation.current
      ) return;

      const oldHeight =
        history.current?.scrollHeight ?? 0;

      setMessages((previous) => {

        const existing = new Set(
          previous.map(
            (item) => item.message_id
          )
        );

        return [
          ...result.filter(
            (item) =>
              !existing.has(item.message_id)
          ),
          ...previous,
        ];

      });

      setHasOlder(
        result.length === MESSAGE_PAGE_SIZE
      );

      window.requestAnimationFrame(() => {
        if (history.current) {
          history.current.scrollTop +=
            history.current.scrollHeight -
            oldHeight;
        }
      });

    } catch (failure) {

      if (mounted.current) {
        setMessages([]);
        setUnavailable(true);
        setError(messageError(failure));
      }

    } finally {

      operation.current = false;

      if (mounted.current) {
        setBusy(false);
      }

    }
  }

  async function send() {

    if (
      operation.current ||
      !body.trim() ||
      unavailable
    ) return;

    operation.current = true;
    setBusy(true);
    setError('');

    const current = ++generation.current;

    const text = body.trim();

    const clientId =
      retryMessage.current?.body === text
        ? retryMessage.current.id
        : crypto.randomUUID();

    retryMessage.current = {
      id: clientId,
      body: text,
    };

    try {

      await assertMessageSession(viewer);

      if (
        !mounted.current ||
        current !== generation.current
      ) return;

      const result = await sendMessage(
        participant.identity_id,
        text,
        clientId
      );

      await assertMessageSession(viewer);

      if (
        !mounted.current ||
        current !== generation.current
      ) return;

      setBody('');
      retryMessage.current = null;

      const updated =
        await findConversation(participant);

      await assertMessageSession(viewer);

      if (
        !mounted.current ||
        current !== generation.current
      ) return;

      if (
        !updated ||
        updated.conversation_id !==
          result.conversation_id
      ) {
        throw new Error(
          'Message sent. Reopen the conversation to continue.'
        );
      }

      onChanged(updated);

      setRevision((old) => old + 1);

    } catch (failure) {

      if (
        mounted.current &&
        current === generation.current
      ) {
        setError(messageError(failure));
      }

    } finally {

      operation.current = false;

      if (mounted.current) {
        setBusy(false);
      }

    }
  }

  async function respond(accept: boolean) {

    if (
      !conversation ||
      operation.current
    ) return;

    operation.current = true;
    setBusy(true);
    setError('');

    const current = ++generation.current;

    try {

      await assertMessageSession(viewer);

      const result =
        await respondToRequest(
          conversation,
          accept
        );

      await assertMessageSession(viewer);

      if (
        !mounted.current ||
        current !== generation.current
      ) return;

      if (!accept) {

        onBack();
        onActivity();

        return;

      }

      onChanged({
        ...conversation,
        status: result.status,
        version: result.version,
        incoming_request: false,
      });

      setRevision((old) => old + 1);

    } catch (failure) {

      if (mounted.current) {
        setError(messageError(failure));
      }

    } finally {

      operation.current = false;

      if (mounted.current) {
        setBusy(false);
      }

    }
  }

  const pending =
    conversation?.status === 'pending';

  const incoming =
    pending &&
    conversation?.incoming_request;

  const canSend =
    !unavailable &&
    !loading &&
    (
      !conversation ||
      conversation.status === 'accepted'
    );

  return (
    <section className={styles.thread}>

      <header className={styles.threadHeader}>

        <button
          type="button"
          className={styles.back}
          aria-label="Back to conversations"
          onClick={onBack}
        >
          {'\u2190'}
        </button>

        <Avatar participant={participant} />

        <Link
          href={`/u/${encodeURIComponent(participant.handle)}`}
          className={styles.threadIdentity}
        >
          <div className={styles.name}>
            {participant.display_name}

            <VerificationBadge
              tier={participant.verification_tier}
            />
          </div>

          <small>@{participant.handle}</small>
        </Link>

      </header>

      <div
        ref={history}
        className={styles.history}
      >

        {!conversation && (
          <div className={styles.introduction}>

            <Avatar participant={participant} />

            <h2>{participant.display_name}</h2>

            <p>
              Introduce yourself and start
              a professional conversation.
            </p>

            <small>
              If you are not connected, your
              first message will be sent as
              a message request.
            </small>

          </div>
        )}

        {loading && (
          <p className={styles.empty}>
            Loading conversation...
          </p>
        )}

        {hasOlder && !unavailable && (
          <button
            type="button"
            className={styles.loadOlder}
            disabled={busy}
            onClick={() => void loadOlder()}
          >
            Load earlier messages
          </button>
        )}

        {messages.map((item) => (

          <div
            key={item.message_id}
            className={
              item.mine
                ? styles.mine
                : styles.theirs
            }
          >

            <div className={styles.bubble}>
              {item.body}
            </div>

            {!item.mine && (
              <ReportLink
                type="direct_message"
                id={item.message_id}
                compact
              />
            )}

            <small>
              {timeLabel(item.created_at)}

              {item.mine &&
                (
                  item.read_at
                    ? ' / Read'
                    : ' / Sent'
                )}
            </small>

          </div>

        ))}

      </div>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {unavailable && (
        <div className={styles.requestNotice}>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => {
              setRevision((old) => old + 1);
            }}
          >
            Retry conversation
          </button>
        </div>
      )}

      {!unavailable && incoming && (

        <div className={styles.requestNotice}>

          <p>
            Accept this message request
            to begin a conversation.
          </p>

          <div className={styles.requestActions}>

            <button
              type="button"
              className={styles.primary}
              disabled={busy}
              onClick={() => void respond(true)}
            >
              Accept
            </button>

            <button
              type="button"
              className={styles.secondary}
              disabled={busy}
              onClick={() => {

                if (
                  window.confirm(
                    'Decline this message request?'
                  )
                ) {
                  void respond(false);
                }

              }}
            >
              Decline
            </button>

          </div>

        </div>

      )}

      {!unavailable &&
        pending &&
        !incoming && (

          <div className={styles.requestNotice}>
            Your introduction has been sent.
            You can continue once the recipient
            accepts your request.
          </div>

        )}

      {!unavailable &&
        conversation?.status === 'declined' && (

          <div className={styles.requestNotice}>
            This conversation is closed.
          </div>

        )}

      {canSend && (

        <form
          className={styles.composer}
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >

          <textarea
            aria-label="Write a message"
            placeholder="Write a message..."
            rows={2}
            maxLength={10000}
            value={body}
            disabled={busy}
            onChange={(event) => {

              setBody(event.target.value);

              if (
                retryMessage.current?.body !==
                  event.target.value.trim()
              ) {
                retryMessage.current = null;
              }

            }}
            onKeyDown={(event) => {

              if (
                event.key === 'Enter' &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();

                if (
                  !busy &&
                  body.trim() &&
                  Array.from(
                    body.trim()
                  ).length <= 5000
                ) {
                  void send();
                }
              }

            }}
          />

          <button
            type="submit"
            className={styles.send}
            aria-label="Send message"
            disabled={
              busy ||
              !body.trim() ||
              Array.from(body.trim()).length > 5000
            }
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13" />
            </svg>
          </button>

        </form>

      )}

    </section>
  );
}
