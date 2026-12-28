import type {
  ChatMediaItemDto,
  ChatMessageDto,
  PartnerAvatarProfile,
} from '@nos/shared';
import {
  AlertCircle,
  Check,
  CheckCheck,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  MessageCircle,
  Send,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { FramedAvatar } from '../components/FramedAvatar';
import {
  PhotoLightbox,
  type LightboxPhoto,
} from '../components/PhotoLightbox';
import { useAuth } from '../context/AuthContext';
import { useRealtime } from '../context/RealtimeContext';
import {
  ApiError,
  apiFetch,
  apiUploadImage,
  type MediaUploadResponse,
} from '../lib/api';

type ChatTab = 'conversation' | 'media';

interface ChatMessagePage {
  messages: ChatMessageDto[];
  nextCursor: string | null;
}

const MESSAGES_PAGE_LIMIT = 30;
const MEDIA_GALLERY_LIMIT = 60;
const MAX_CHAT_PHOTOS = 10;
const TYPING_THROTTLE_MS = 2_000;
const TYPING_IDLE_STOP_MS = 2_500;
const PARTNER_TYPING_TIMEOUT_MS = 4_000;

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function getLocalDayKey(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDayLabel(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  const key = getLocalDayKey(date);
  if (key === getLocalDayKey(today)) {
    return 'Hoje';
  }
  if (key === getLocalDayKey(yesterday)) {
    return 'Ontem';
  }

  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

function appendUniqueMessage(
  existing: ChatMessageDto[],
  incoming: ChatMessageDto,
): ChatMessageDto[] {
  if (existing.some((msg) => msg.id === incoming.id)) {
    return existing;
  }
  return [...existing, incoming];
}

function prependUniqueMessages(
  existing: ChatMessageDto[],
  older: ChatMessageDto[],
): ChatMessageDto[] {
  const seen = new Set(existing.map((msg) => msg.id));
  const uniqueOlder = older.filter((msg) => {
    if (seen.has(msg.id)) {
      return false;
    }
    seen.add(msg.id);
    return true;
  });
  if (uniqueOlder.length === 0) {
    return existing;
  }
  return [...uniqueOlder, ...existing];
}

function mergeMissedMessages(
  existing: ChatMessageDto[],
  incoming: ChatMessageDto[],
): ChatMessageDto[] {
  const existingIds = new Set(existing.map((msg) => msg.id));
  const added = incoming.filter((msg) => {
    if (existingIds.has(msg.id)) {
      return false;
    }
    existingIds.add(msg.id);
    return true;
  });
  if (added.length === 0) {
    return existing;
  }
  return [...existing, ...added].sort((a, b) => {
    const timeA = Date.parse(a.createdAt);
    const timeB = Date.parse(b.createdAt);
    if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) {
      return timeA - timeB;
    }
    if (a.createdAt !== b.createdAt) {
      return a.createdAt.localeCompare(b.createdAt);
    }
    return a.id.localeCompare(b.id);
  });
}

export function ChatPage() {
  const { user } = useAuth();
  const { status, subscribe, send } = useRealtime();

  const [activeTab, setActiveTab] = useState<ChatTab>('conversation');
  const [messages, setMessages] = useState<ChatMessageDto[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState<string | null>(null);

  const [partnerProfile, setPartnerProfile] =
    useState<PartnerAvatarProfile | null>(null);

  // Media gallery tab state
  const [mediaItems, setMediaItems] = useState<ChatMediaItemDto[]>([]);
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const [mediaDirty, setMediaDirty] = useState(false);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);

  // Composer state
  const [draft, setDraft] = useState('');
  const [pendingMedia, setPendingMedia] = useState<MediaUploadResponse[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [sending, setSending] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);

  // Live typing indicator state
  const [partnerTyping, setPartnerTyping] = useState(false);

  // Lightbox state
  const [lightbox, setLightbox] = useState<{
    photos: readonly LightboxPhoto[];
    index: number;
  } | null>(null);

  // Refs for lifecycle & DOM management
  const mountedRef = useRef(true);
  const initialLoadSeqRef = useRef(0);
  const activeTabRef = useRef<ChatTab>(activeTab);
  const messagesLoadedRef = useRef(false);
  const messagesRef = useRef<ChatMessageDto[]>([]);
  const prevWsStatusRef = useRef(status);
  const hasSeenOpenRef = useRef(status === 'open');
  const needsReconnectCatchUpRef = useRef(false);
  const catchUpInFlightRef = useRef(false);
  const pendingCatchUpRef = useRef(false);
  const sendRef = useRef(send);
  const userRef = useRef(user);
  const conversationTabRef = useRef<HTMLButtonElement | null>(null);
  const mediaTabRef = useRef<HTMLButtonElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messageListRef = useRef<HTMLDivElement | null>(null);
  const shouldScrollBottomRef = useRef(false);
  const prependScrollAnchorRef = useRef<{
    scrollHeight: number;
    scrollTop: number;
  } | null>(null);

  const isTypingSentRef = useRef(false);
  const lastTypingSentAtRef = useRef(0);
  const typingIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const partnerTypingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  activeTabRef.current = activeTab;
  sendRef.current = send;
  userRef.current = user;

  const updateMessages = useCallback(
    (updater: (prev: ChatMessageDto[]) => ChatMessageDto[]) => {
      const next = updater(messagesRef.current);
      messagesRef.current = next;
      setMessages(next);
      return next;
    },
    [],
  );

  const stopOutgoingTyping = useCallback(() => {
    if (typingIdleTimerRef.current !== null) {
      clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = null;
    }
    if (isTypingSentRef.current) {
      isTypingSentRef.current = false;
      sendRef.current({ type: 'typing', isTyping: false });
    }
  }, []);

  const clearPartnerTypingTimer = useCallback(() => {
    if (partnerTypingTimerRef.current !== null) {
      clearTimeout(partnerTypingTimerRef.current);
      partnerTypingTimerRef.current = null;
    }
  }, []);

  const markReadSilently = useCallback(() => {
    if (!mountedRef.current) {
      return;
    }
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden'
    ) {
      return;
    }
    void apiFetch<{ readAt: string; updatedCount: number }>('/api/chat/read', {
      method: 'POST',
    }).catch(() => {
      // Read receipt failures must never interrupt reading or composing.
    });
  }, []);

  const loadInitialMessages = useCallback(async () => {
    const loadSeq = ++initialLoadSeqRef.current;
    setMessagesError(null);
    setOlderError(null);
    setLoadingMessages(true);
    try {
      const page = await apiFetch<ChatMessagePage>(
        `/api/chat/messages?limit=${MESSAGES_PAGE_LIMIT}`,
      );
      if (!mountedRef.current || initialLoadSeqRef.current !== loadSeq) {
        return;
      }
      messagesLoadedRef.current = true;
      updateMessages(() => page.messages);
      setNextCursor(page.nextCursor);
      shouldScrollBottomRef.current = true;
      markReadSilently();
    } catch (err) {
      if (!mountedRef.current || initialLoadSeqRef.current !== loadSeq) {
        return;
      }
      messagesLoadedRef.current = false;
      setMessagesError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar as mensagens agora.',
      );
    } finally {
      if (mountedRef.current && initialLoadSeqRef.current === loadSeq) {
        setLoadingMessages(false);
      }
    }
  }, [markReadSilently, updateMessages]);

  const loadMediaGallery = useCallback(async () => {
    setMediaError(null);
    setLoadingMedia(true);
    try {
      const res = await apiFetch<{ items: ChatMediaItemDto[] }>(
        `/api/chat/media?limit=${MEDIA_GALLERY_LIMIT}`,
      );
      setMediaItems(res.items);
      setMediaLoaded(true);
      setMediaDirty(false);
    } catch (err) {
      setMediaError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar a galeria agora.',
      );
    } finally {
      setLoadingMedia(false);
    }
  }, []);

  const catchUpMissedMessages = useCallback(async () => {
    if (!mountedRef.current || !messagesLoadedRef.current) {
      return;
    }
    if (catchUpInFlightRef.current) {
      pendingCatchUpRef.current = true;
      return;
    }

    catchUpInFlightRef.current = true;
    try {
      const page = await apiFetch<ChatMessagePage>(
        `/api/chat/messages?limit=${MESSAGES_PAGE_LIMIT}`,
      );
      if (!mountedRef.current) {
        return;
      }

      const existingIds = new Set(messagesRef.current.map((msg) => msg.id));
      const added = page.messages.filter((msg) => !existingIds.has(msg.id));
      if (added.length === 0) {
        return;
      }

      updateMessages((prev) => mergeMissedMessages(prev, page.messages));

      if (added.some((msg) => msg.media.length > 0)) {
        if (activeTabRef.current === 'media') {
          void loadMediaGallery();
        } else {
          setMediaDirty(true);
        }
      }

      const currentUsername = userRef.current?.username;
      if (
        currentUsername !== undefined &&
        added.some((msg) => msg.sender.username !== currentUsername)
      ) {
        markReadSilently();
      }
    } catch {
      // Transient catch-up failures must not disrupt the loaded conversation.
    } finally {
      catchUpInFlightRef.current = false;
      if (
        pendingCatchUpRef.current &&
        mountedRef.current &&
        messagesLoadedRef.current
      ) {
        pendingCatchUpRef.current = false;
        void catchUpMissedMessages();
      }
    }
  }, [loadMediaGallery, markReadSilently, updateMessages]);

  // Catch up on missed messages after WebSocket reconnects
  useEffect(() => {
    const prevStatus = prevWsStatusRef.current;
    prevWsStatusRef.current = status;

    if (status === 'open') {
      const shouldCatchUp =
        needsReconnectCatchUpRef.current ||
        (hasSeenOpenRef.current && prevStatus !== 'open');
      hasSeenOpenRef.current = true;
      if (shouldCatchUp && messagesLoadedRef.current) {
        needsReconnectCatchUpRef.current = false;
        void catchUpMissedMessages();
      }
    } else if (
      (status === 'closed' &&
        (hasSeenOpenRef.current || messagesLoadedRef.current)) ||
      (status === 'connecting' && hasSeenOpenRef.current)
    ) {
      needsReconnectCatchUpRef.current = true;
    }
  }, [catchUpMissedMessages, status]);

  // Initial load of messages
  useEffect(() => {
    void loadInitialMessages();
  }, [loadInitialMessages]);

  // Load partner framed avatar profile once authenticated user is available
  useEffect(() => {
    if (!user) {
      return;
    }
    let active = true;
    void apiFetch<{ profiles: PartnerAvatarProfile[] }>(
      '/api/avatars/profiles',
    )
      .then((res) => {
        if (!active) {
          return;
        }
        const other =
          res.profiles.find((p) => p.username !== user.username) ?? null;
        setPartnerProfile(other);
      })
      .catch(() => {
        // Keep fallback initials cleanly when avatar profile lookup fails.
      });
    return () => {
      active = false;
    };
  }, [user]);

  // Lazy-load media gallery when entering Mídia tab (or refreshing after new photos)
  useEffect(() => {
    if (activeTab === 'media' && (!mediaLoaded || mediaDirty)) {
      void loadMediaGallery();
    }
  }, [activeTab, loadMediaGallery, mediaDirty, mediaLoaded]);

  // Focus signaling: focused: true on open/reconnect while visible; focused: false when hidden
  useEffect(() => {
    const sendFocus = () => {
      const visible =
        typeof document === 'undefined' ||
        document.visibilityState !== 'hidden';
      send({ type: 'chat_focus', focused: visible });
      if (!visible) {
        stopOutgoingTyping();
      }
      return visible;
    };

    if (status === 'open') {
      sendFocus();
    }

    const handleVisibilityChange = () => {
      if (!mountedRef.current) {
        return;
      }
      const visible = sendFocus();
      if (visible && messagesLoadedRef.current) {
        markReadSilently();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
      return () => {
        document.removeEventListener(
          'visibilitychange',
          handleVisibilityChange,
        );
      };
    }
    return undefined;
  }, [markReadSilently, send, status, stopOutgoingTyping]);

  // Unmount-only cleanup: release chat_focus & clear timers/typing indicator
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearPartnerTypingTimer();
      stopOutgoingTyping();
      sendRef.current({ type: 'chat_focus', focused: false });
    };
  }, [clearPartnerTypingTimer, stopOutgoingTyping]);

  // WebSocket event subscriptions
  useEffect(() => {
    const unsubMessage = subscribe('chat_message', (event) => {
      if (!mountedRef.current) {
        return;
      }
      const incoming = event.message;
      const isNearBottom = (() => {
        const el = messageListRef.current;
        if (!el) {
          return true;
        }
        return el.scrollHeight - el.scrollTop - el.clientHeight < 140;
      })();

      updateMessages((prev) => {
        const next = appendUniqueMessage(prev, incoming);
        if (next !== prev && isNearBottom) {
          shouldScrollBottomRef.current = true;
        }
        return next;
      });

      if (incoming.media.length > 0) {
        if (activeTabRef.current === 'media') {
          void loadMediaGallery();
        } else {
          setMediaDirty(true);
        }
      }

      const currentUsername = userRef.current?.username;
      if (
        currentUsername !== undefined &&
        incoming.sender.username !== currentUsername
      ) {
        clearPartnerTypingTimer();
        setPartnerTyping(false);
        markReadSilently();
      }
    });

    const unsubRead = subscribe('chat_read', (event) => {
      const currentUsername = userRef.current?.username;
      if (event.readerUsername === currentUsername) {
        return;
      }
      const readAtMs = new Date(event.readAt).getTime();
      updateMessages((prev) => {
        let changed = false;
        const updated = prev.map((msg) => {
          if (msg.sender.username !== currentUsername || msg.readAt !== null) {
            return msg;
          }
          const createdMs = new Date(msg.createdAt).getTime();
          if (
            Number.isNaN(readAtMs) ||
            Number.isNaN(createdMs) ||
            createdMs <= readAtMs
          ) {
            changed = true;
            return { ...msg, readAt: event.readAt };
          }
          return msg;
        });
        return changed ? updated : prev;
      });
    });

    const unsubTyping = subscribe('chat_typing', (event) => {
      if (event.username === userRef.current?.username) {
        return;
      }
      clearPartnerTypingTimer();
      if (event.isTyping) {
        setPartnerTyping(true);
        partnerTypingTimerRef.current = setTimeout(() => {
          partnerTypingTimerRef.current = null;
          setPartnerTyping(false);
        }, PARTNER_TYPING_TIMEOUT_MS);
      } else {
        setPartnerTyping(false);
      }
    });

    return () => {
      unsubMessage();
      unsubRead();
      unsubTyping();
    };
  }, [
    clearPartnerTypingTimer,
    loadMediaGallery,
    markReadSilently,
    subscribe,
    updateMessages,
  ]);

  // Keep scroll anchored when prepending older messages or appending new ones
  useLayoutEffect(() => {
    const el = messageListRef.current;
    if (!el) {
      return;
    }

    if (prependScrollAnchorRef.current) {
      const { scrollHeight, scrollTop } = prependScrollAnchorRef.current;
      prependScrollAnchorRef.current = null;
      el.scrollTop = scrollTop + (el.scrollHeight - scrollHeight);
      return;
    }

    if (shouldScrollBottomRef.current) {
      shouldScrollBottomRef.current = false;
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  async function handleLoadOlder() {
    if (!nextCursor || loadingOlder) {
      return;
    }
    setOlderError(null);
    setLoadingOlder(true);

    try {
      const page = await apiFetch<ChatMessagePage>(
        `/api/chat/messages?before=${encodeURIComponent(nextCursor)}&limit=${MESSAGES_PAGE_LIMIT}`,
      );
      if (!mountedRef.current) {
        return;
      }
      const el = messageListRef.current;
      if (el) {
        prependScrollAnchorRef.current = {
          scrollHeight: el.scrollHeight,
          scrollTop: el.scrollTop,
        };
      }
      updateMessages((prev) => prependUniqueMessages(prev, page.messages));
      setNextCursor(page.nextCursor);
    } catch (err) {
      if (!mountedRef.current) {
        return;
      }
      prependScrollAnchorRef.current = null;
      setOlderError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar mensagens anteriores.',
      );
    } finally {
      if (mountedRef.current) {
        setLoadingOlder(false);
      }
    }
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const nextTab: ChatTab =
        activeTab === 'conversation' ? 'media' : 'conversation';
      setActiveTab(nextTab);
      if (nextTab === 'conversation') {
        conversationTabRef.current?.focus();
      } else {
        mediaTabRef.current?.focus();
      }
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveTab('conversation');
      conversationTabRef.current?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveTab('media');
      mediaTabRef.current?.focus();
    }
  }

  function handleDraftChange(value: string) {
    setDraft(value);
    if (value.trim().length > 0) {
      const now = Date.now();
      if (
        !isTypingSentRef.current ||
        now - lastTypingSentAtRef.current >= TYPING_THROTTLE_MS
      ) {
        send({ type: 'typing', isTyping: true });
        isTypingSentRef.current = true;
        lastTypingSentAtRef.current = now;
      }
      if (typingIdleTimerRef.current !== null) {
        clearTimeout(typingIdleTimerRef.current);
      }
      typingIdleTimerRef.current = setTimeout(() => {
        typingIdleTimerRef.current = null;
        if (isTypingSentRef.current) {
          isTypingSentRef.current = false;
          sendRef.current({ type: 'typing', isTyping: false });
        }
      }, TYPING_IDLE_STOP_MS);
    } else {
      stopOutgoingTyping();
    }
  }

  async function handleSelectPhotos(event: ChangeEvent<HTMLInputElement>) {
    if (loadingMessages || messagesError !== null) {
      event.target.value = '';
      return;
    }
    const fileList = event.target.files;
    if (!fileList || fileList.length === 0) {
      return;
    }
    const files = Array.from(fileList);
    event.target.value = '';

    const remaining = MAX_CHAT_PHOTOS - pendingMedia.length;
    if (remaining <= 0) {
      setComposerError(
        `Limite máximo de ${MAX_CHAT_PHOTOS} fotos por mensagem.`,
      );
      return;
    }

    const overflowCount = Math.max(0, files.length - remaining);
    const toUpload = files.slice(0, remaining);

    setComposerError(null);
    setUploadingMedia(true);
    try {
      const results = await Promise.allSettled(
        toUpload.map((file) => apiUploadImage(file, 'private_chat')),
      );

      const succeeded: MediaUploadResponse[] = [];
      let failedCount = 0;
      let firstError: unknown = null;

      for (const result of results) {
        if (result.status === 'fulfilled') {
          succeeded.push(result.value);
        } else {
          failedCount += 1;
          if (firstError === null) {
            firstError = result.reason;
          }
        }
      }

      if (succeeded.length > 0) {
        setPendingMedia((prev) => [...prev, ...succeeded]);
      }

      if (failedCount > 0) {
        const detail =
          firstError instanceof ApiError ? ` (${firstError.message})` : '';
        const keptSuffix =
          succeeded.length > 0 ? ' As demais foram mantidas.' : '';
        setComposerError(
          failedCount === 1
            ? `1 foto não pôde ser enviada${detail}.${keptSuffix}`
            : `${failedCount} fotos não puderam ser enviadas${detail}.${keptSuffix}`,
        );
      } else if (overflowCount > 0) {
        setComposerError(
          `Apenas ${MAX_CHAT_PHOTOS} fotos podem ser enviadas por mensagem.`,
        );
      }
    } finally {
      setUploadingMedia(false);
    }
  }

  function handleRemovePendingMedia(mediaId: string) {
    setPendingMedia((prev) => prev.filter((item) => item.id !== mediaId));
  }

  async function submitMessage() {
    if (loadingMessages || messagesError !== null) {
      return;
    }
    const body = draft.trim();
    const mediaIds = pendingMedia.map((m) => m.id);
    if (
      (body.length === 0 && mediaIds.length === 0) ||
      uploadingMedia ||
      sending
    ) {
      return;
    }

    setComposerError(null);
    setSending(true);
    stopOutgoingTyping();

    try {
      const created = await apiFetch<ChatMessageDto>('/api/chat/messages', {
        method: 'POST',
        body: JSON.stringify({ body, mediaIds }),
      });
      shouldScrollBottomRef.current = true;
      updateMessages((prev) => appendUniqueMessage(prev, created));
      setDraft('');
      setPendingMedia([]);
      if (created.media.length > 0) {
        if (activeTabRef.current === 'media') {
          void loadMediaGallery();
        } else {
          setMediaDirty(true);
        }
      }
    } catch (err) {
      setComposerError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível enviar sua mensagem agora.',
      );
    } finally {
      setSending(false);
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitMessage();
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submitMessage();
    }
  }

  const partnerName = useMemo(() => {
    if (partnerProfile?.displayName) {
      return partnerProfile.displayName;
    }
    return user?.username === 'thiago' ? 'Nathaly' : 'Thiago';
  }, [partnerProfile, user]);

  const mediaGalleryPhotos = useMemo<LightboxPhoto[]>(
    () =>
      mediaItems.map((item, idx) => ({
        id: item.id,
        url: item.url,
        alt: `Foto ${idx + 1} de ${mediaItems.length} enviada por ${item.sender.displayName}`,
      })),
    [mediaItems],
  );

  const composerDisabled = loadingMessages || messagesError !== null;
  const canSend =
    !composerDisabled &&
    (draft.trim().length > 0 || pendingMedia.length > 0) &&
    !uploadingMedia &&
    !sending;

  let previousDayKey: string | null = null;

  return (
    <div className="flex h-[calc(100dvh-156px-max(12px,env(safe-area-inset-top))-max(12px,env(safe-area-inset-bottom)))] min-h-[320px] flex-col gap-4 md:h-[calc(100dvh-72px)] md:min-h-[520px]">
      {/* Header with partner FramedAvatar & live status */}
      <header className="flex shrink-0 items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <FramedAvatar
            displayName={partnerName}
            avatarUrl={partnerProfile?.avatarUrl ?? null}
            frame={partnerProfile?.activeFrame ?? null}
            size={44}
          />
          <div className="min-w-0">
            <p className="m-0 text-[11px] font-medium tracking-[0.04em] text-[var(--nos-ink-secondary)] uppercase">
              Chat privado
            </p>
            <h1 className="font-display m-0 truncate text-[24px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--nos-ink-primary)]">
              {partnerName}
            </h1>
            <p
              aria-live="polite"
              className="m-0 mt-0.5 flex items-center gap-1.5 text-[12px] font-medium leading-tight"
            >
              {partnerTyping ? (
                <span className="text-[var(--nos-pink-text)]">
                  digitando...
                </span>
              ) : status === 'open' ? (
                <>
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-[var(--nos-green)]"
                  />
                  <span className="text-[var(--nos-green-text)]">
                    Canal ao vivo
                  </span>
                </>
              ) : status === 'connecting' ? (
                <span className="text-[var(--nos-ink-secondary)]">
                  Conectando...
                </span>
              ) : (
                <span className="text-[var(--nos-ink-secondary)]">
                  Conversa privada
                </span>
              )}
            </p>
          </div>
        </div>
      </header>

      {/* WAI-ARIA Tabs: Conversa / Mídia */}
      <div
        role="tablist"
        aria-label="Seções do chat"
        className="grid shrink-0 grid-cols-2 gap-1 rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] p-1"
      >
        <button
          ref={conversationTabRef}
          id="tab-chat-conversation"
          type="button"
          role="tab"
          aria-selected={activeTab === 'conversation'}
          aria-controls="panel-chat-conversation"
          tabIndex={activeTab === 'conversation' ? 0 : -1}
          onClick={() => setActiveTab('conversation')}
          onKeyDown={handleTabKeyDown}
          className={[
            'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] px-4 text-[14px] font-medium transition-colors duration-150',
            activeTab === 'conversation'
              ? 'bg-[var(--nos-elevated)] text-[var(--nos-pink-text)]'
              : 'text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
          ].join(' ')}
        >
          <MessageCircle size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>Conversa</span>
        </button>

        <button
          ref={mediaTabRef}
          id="tab-chat-media"
          type="button"
          role="tab"
          aria-selected={activeTab === 'media'}
          aria-controls="panel-chat-media"
          tabIndex={activeTab === 'media' ? 0 : -1}
          onClick={() => setActiveTab('media')}
          onKeyDown={handleTabKeyDown}
          className={[
            'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[10px] px-4 text-[14px] font-medium transition-colors duration-150',
            activeTab === 'media'
              ? 'bg-[var(--nos-elevated)] text-[var(--nos-pink-text)]'
              : 'text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
          ].join(' ')}
        >
          <ImageIcon size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>Mídia</span>
        </button>
      </div>

      {/* Tabpanel 1: Conversa (always mounted) */}
      <div
        id="panel-chat-conversation"
        role="tabpanel"
        aria-labelledby="tab-chat-conversation"
        tabIndex={0}
        hidden={activeTab !== 'conversation'}
        className={
          activeTab === 'conversation'
            ? 'flex min-h-0 flex-1 flex-col overflow-hidden rounded-[18px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nos-pink)]'
            : 'hidden'
        }
      >
        <div
          ref={messageListRef}
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4"
        >
          {loadingMessages ? (
            <div className="flex flex-1 items-center justify-center py-10 text-[14px] text-[var(--nos-ink-secondary)]">
              Carregando mensagens...
            </div>
          ) : messagesError ? (
            <div
              role="alert"
              className="my-auto flex flex-col items-start gap-3 rounded-[14px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-4 py-4 text-[14px] leading-[1.45] text-[var(--nos-ink-primary)]"
            >
              <span className="flex items-start gap-2.5">
                <AlertCircle
                  size={18}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-[var(--nos-ink-primary)]"
                />
                <span>{messagesError}</span>
              </span>
              <button
                type="button"
                onClick={() => void loadInitialMessages()}
                className="nos-btn-secondary px-3.5 text-[13px]"
              >
                Tentar novamente
              </button>
            </div>
          ) : (
            <>
              {olderError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3.5 py-2.5 text-[13px] leading-[1.4] text-[var(--nos-ink-primary)]"
                >
                  <AlertCircle
                    size={16}
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="mt-0.5 shrink-0"
                  />
                  <span>{olderError}</span>
                </div>
              ) : null}

              {nextCursor ? (
                <div className="flex justify-center pb-1">
                  <button
                    type="button"
                    disabled={loadingOlder}
                    onClick={() => void handleLoadOlder()}
                    className="nos-btn-secondary px-4 text-[13px]"
                  >
                    {loadingOlder
                      ? 'Carregando...'
                      : 'Carregar mensagens anteriores'}
                  </button>
                </div>
              ) : null}

              {messages.length === 0 ? (
                <div className="my-auto flex flex-col items-center gap-3 px-4 py-10 text-center">
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-[14px] bg-[var(--nos-elevated)] text-[var(--nos-ink-secondary)]">
                    <MessageCircle
                      size={20}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </span>
                  <div className="flex flex-col gap-1">
                    <p className="font-display m-0 text-[16px] font-semibold text-[var(--nos-ink-primary)]">
                      Nenhuma mensagem ainda
                    </p>
                    <p className="m-0 max-w-[300px] text-[13px] leading-[1.45] text-[var(--nos-ink-secondary)]">
                      Escreva a primeira mensagem ou envie uma foto para abrir a
                      conversa privada.
                    </p>
                  </div>
                </div>
              ) : (
                messages.map((message) => {
                  const isMine = message.sender.username === user?.username;
                  const parsedDate = new Date(message.createdAt);
                  const dayKey = Number.isNaN(parsedDate.getTime())
                    ? null
                    : getLocalDayKey(parsedDate);
                  const showDaySeparator =
                    dayKey !== null && dayKey !== previousDayKey;
                  if (dayKey !== null) {
                    previousDayKey = dayKey;
                  }
                  const dayLabel = showDaySeparator
                    ? formatDayLabel(message.createdAt)
                    : null;

                  const messagePhotos: LightboxPhoto[] = message.media.map(
                    (media, idx) => ({
                      id: media.id,
                      url: media.url,
                      alt: `Foto ${idx + 1} de ${message.media.length} enviada por ${message.sender.displayName}`,
                    }),
                  );

                  return (
                    <div key={message.id} className="flex flex-col gap-2">
                      {dayLabel ? (
                        <div className="my-1 flex justify-center">
                          <span className="tabular-nums-nos rounded-full border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3 py-1 text-[11px] font-medium text-[var(--nos-ink-secondary)]">
                            {dayLabel}
                          </span>
                        </div>
                      ) : null}

                      <article
                        className={[
                          'flex max-w-[85%] flex-col gap-2 px-3.5 py-2.5 sm:max-w-[75%]',
                          isMine
                            ? 'self-end rounded-[18px] rounded-br-[6px] border border-[rgba(255,77,148,0.34)] bg-[rgba(255,77,148,0.18)] text-[var(--nos-ink-primary)]'
                            : 'self-start rounded-[18px] rounded-bl-[6px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] text-[var(--nos-ink-primary)]',
                        ].join(' ')}
                      >
                        {message.media.length > 0 ? (
                          <div
                            className={
                              message.media.length === 1
                                ? 'grid grid-cols-1 gap-1.5'
                                : 'grid grid-cols-2 gap-1.5'
                            }
                          >
                            {message.media.map((media, idx) => (
                              <button
                                key={media.id}
                                type="button"
                                aria-label={`Abrir foto ${idx + 1} de ${message.media.length}`}
                                onClick={() =>
                                  setLightbox({
                                    photos: messagePhotos,
                                    index: idx,
                                  })
                                }
                                className="group block min-h-[44px] min-w-[44px] overflow-hidden rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-0 text-left"
                              >
                                <img
                                  src={media.url}
                                  alt={`Foto enviada por ${message.sender.displayName}`}
                                  className={
                                    message.media.length === 1
                                      ? 'max-h-[260px] w-full object-cover transition-transform duration-150 group-hover:scale-[1.02]'
                                      : 'aspect-square w-full object-cover transition-transform duration-150 group-hover:scale-[1.02]'
                                  }
                                />
                              </button>
                            ))}
                          </div>
                        ) : null}

                        {message.body.length > 0 ? (
                          <p className="m-0 whitespace-pre-wrap break-words text-[15px] leading-[1.45] text-[var(--nos-ink-primary)]">
                            {message.body}
                          </p>
                        ) : null}

                        <div
                          className={[
                            'flex items-center gap-1.5 text-[11px] font-medium leading-none text-[var(--nos-ink-secondary)]',
                            isMine ? 'justify-end' : 'justify-start',
                          ].join(' ')}
                        >
                          <time
                            dateTime={message.createdAt}
                            className="tabular-nums-nos"
                          >
                            {formatMessageTime(message.createdAt)}
                          </time>

                          {isMine ? (
                            <span className="inline-flex items-center gap-1">
                              {message.readAt ? (
                                <>
                                  <CheckCheck
                                    size={14}
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                    className="text-[var(--nos-blue-text)]"
                                  />
                                  <span className="text-[var(--nos-blue-text)]">
                                    Lida
                                  </span>
                                </>
                              ) : (
                                <>
                                  <Check
                                    size={14}
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                  />
                                  <span>Enviada</span>
                                </>
                              )}
                            </span>
                          ) : null}
                        </div>
                      </article>
                    </div>
                  );
                })
              )}
            </>
          )}
        </div>

        {/* Safe-area composer */}
        <div className="shrink-0 border-t border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] px-3 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          {composerError ? (
            <div
              role="alert"
              className="mb-2.5 flex items-start gap-2 rounded-[12px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-3 py-2.5 text-[13px] leading-[1.4] text-[var(--nos-ink-primary)]"
            >
              <AlertCircle
                size={16}
                strokeWidth={1.75}
                aria-hidden="true"
                className="mt-0.5 shrink-0 text-[var(--nos-ink-primary)]"
              />
              <span>{composerError}</span>
            </div>
          ) : null}

          {pendingMedia.length > 0 ? (
            <div className="mb-2.5 flex items-center gap-2 overflow-x-auto pb-1">
              {pendingMedia.map((item, idx) => (
                <div
                  key={item.id}
                  className="relative h-20 w-20 shrink-0 overflow-hidden rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)]"
                >
                  <img
                    src={item.url}
                    alt={`Foto anexada ${idx + 1}`}
                    className="h-full w-full object-cover"
                  />
                  <button
                    type="button"
                    aria-label={`Remover foto anexada ${idx + 1}`}
                    onClick={() => handleRemovePendingMedia(item.id)}
                    className="absolute top-0 right-0 inline-flex h-11 w-11 items-center justify-center rounded-full bg-transparent text-[var(--nos-ink-primary)]"
                  >
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--nos-border-subtle)] bg-[rgba(5,5,7,0.88)]">
                      <X size={14} strokeWidth={2} aria-hidden="true" />
                    </span>
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <form
            onSubmit={handleFormSubmit}
            className="flex items-end gap-2"
            noValidate
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              disabled={
                composerDisabled ||
                uploadingMedia ||
                pendingMedia.length >= MAX_CHAT_PHOTOS
              }
              aria-label="Selecionar fotos para o chat"
              onChange={(e) => void handleSelectPhotos(e)}
              className="hidden"
            />

            <button
              type="button"
              disabled={
                composerDisabled ||
                uploadingMedia ||
                pendingMedia.length >= MAX_CHAT_PHOTOS
              }
              onClick={() => fileInputRef.current?.click()}
              aria-label="Adicionar fotos"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-elevated)] text-[var(--nos-ink-primary)] transition-colors hover:border-[rgba(255,255,255,0.22)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {uploadingMedia ? (
                <Loader2
                  size={20}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="animate-spin"
                />
              ) : (
                <ImagePlus size={20} strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>

            <textarea
              aria-label="Mensagem"
              rows={1}
              maxLength={4000}
              disabled={composerDisabled}
              value={draft}
              onChange={(e) => handleDraftChange(e.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder="Escreva uma mensagem..."
              className="nos-input min-h-[44px] max-h-[120px] flex-1 resize-none py-2.5 text-[16px] leading-[1.4] disabled:cursor-not-allowed disabled:opacity-45"
            />

            <button
              type="submit"
              disabled={!canSend}
              aria-label="Enviar mensagem"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border-0 bg-[var(--nos-pink)] text-[var(--nos-canvas)] transition-opacity hover:opacity-92 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {sending ? (
                <Loader2
                  size={20}
                  strokeWidth={2}
                  aria-hidden="true"
                  className="animate-spin"
                />
              ) : (
                <Send size={19} strokeWidth={2} aria-hidden="true" />
              )}
            </button>
          </form>
        </div>
      </div>

      {/* Tabpanel 2: Mídia (always mounted) */}
      <div
        id="panel-chat-media"
        role="tabpanel"
        aria-labelledby="tab-chat-media"
        tabIndex={0}
        hidden={activeTab !== 'media'}
        className={
          activeTab === 'media'
            ? 'flex min-h-0 flex-1 flex-col overflow-y-auto rounded-[18px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nos-pink)]'
            : 'hidden'
        }
      >
        {loadingMedia && !mediaLoaded ? (
          <div className="flex flex-1 items-center justify-center py-10 text-[14px] text-[var(--nos-ink-secondary)]">
            Carregando fotos compartilhadas...
          </div>
        ) : mediaError ? (
          <div
            role="alert"
            className="my-auto flex flex-col items-start gap-3 rounded-[14px] border border-[rgba(250,250,252,0.28)] bg-[var(--nos-elevated)] px-4 py-4 text-[14px] leading-[1.45] text-[var(--nos-ink-primary)]"
          >
            <span className="flex items-start gap-2.5">
              <AlertCircle
                size={18}
                strokeWidth={1.75}
                aria-hidden="true"
                className="mt-0.5 shrink-0 text-[var(--nos-ink-primary)]"
              />
              <span>{mediaError}</span>
            </span>
            <button
              type="button"
              onClick={() => void loadMediaGallery()}
              className="nos-btn-secondary px-3.5 text-[13px]"
            >
              Tentar novamente
            </button>
          </div>
        ) : mediaItems.length === 0 ? (
          <div className="my-auto flex flex-col items-center gap-3 px-4 py-10 text-center">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-[14px] bg-[var(--nos-elevated)] text-[var(--nos-ink-secondary)]">
              <ImageIcon size={20} strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="flex flex-col gap-1">
              <p className="font-display m-0 text-[16px] font-semibold text-[var(--nos-ink-primary)]">
                Nenhuma foto compartilhada ainda
              </p>
              <p className="m-0 max-w-[300px] text-[13px] leading-[1.45] text-[var(--nos-ink-secondary)]">
                Todas as fotos enviadas na conversa aparecem organizadas aqui.
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {mediaItems.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                aria-label={`Abrir foto ${idx + 1} de ${mediaItems.length} enviada por ${item.sender.displayName}`}
                onClick={() =>
                  setLightbox({ photos: mediaGalleryPhotos, index: idx })
                }
                className="group relative aspect-square min-h-[44px] min-w-[44px] overflow-hidden rounded-[12px] border border-[var(--nos-border-subtle)] bg-[var(--nos-canvas)] p-0"
              >
                <img
                  src={item.url}
                  alt={`Foto enviada por ${item.sender.displayName}`}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-[1.03]"
                />
              </button>
            ))}
          </div>
        )}
      </div>

      {lightbox ? (
        <PhotoLightbox
          photos={lightbox.photos}
          initialIndex={lightbox.index}
          onClose={() => setLightbox(null)}
        />
      ) : null}
    </div>
  );
}
