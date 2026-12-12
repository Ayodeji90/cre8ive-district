"use client"

import * as React from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { getSession } from 'next-auth/react'
import {
  chatApi,
  businessesApi,
  type ChatResumeRequest,
  type ChatResumeResponse,
  type WorkspaceState,
  type ApprovalItem,
} from '@cre8ive/api-client'

// ---------------------------------------------------------------------------
// Legacy re-exports (kept for downstream chat components; do not remove)
// ---------------------------------------------------------------------------

export interface ChatMessageItem {
  id: string
  role: 'customer' | 'assistant' | 'system'
  content: string
  createdAt: string
  isStreaming?: boolean
}

export interface ExtractedBrandContext {
  conversation_stage?: string
  business_name?: string
  description?: string
  industry?: string
  target_audience?: string
  style_keywords?: string[]
  mood?: string
  ready_to_generate?: boolean
  [key: string]: unknown
}

// ---------------------------------------------------------------------------
// Public hook contract
// ---------------------------------------------------------------------------

export interface UseAbijaChatOptions {
  /** The business whose workspace state + chat to drive. Required. */
  businessId: string
  /** Optional API override for tests. When omitted, uses the real @cre8ive/api-client. */
  api?: {
    state: (businessId: string) => Promise<WorkspaceState>
    resume: (businessId: string, body: ChatResumeRequest) => Promise<ChatResumeResponse>
    wsConnect: (conversationId: string) => void
  }
  /**
   * Initial idea for a fresh session. When provided (including via ?idea= parsed
   * from the URL by the caller), it is sent as `initial_idea` ONLY on the first
   * resume of a fresh session (no active_conversation). On resume / business switch
   * it is sent as null.
   */
  initialIdea?: string | null
  /** Load workspace state first, but wait for onboarding before starting a fresh chat. */
  deferResume?: boolean
  /**
   * Bump to re-run the ordered `/state` → `/chat/resume` load for the current
   * business (used by the workspace's "Try again" affordance). Unrelated to
   * `retry`, which retries a failed approval execution.
   */
  reloadToken?: number
}

/** The resume response normalized with a convenient `id` alias. */
export interface AbijaConversation extends ChatResumeResponse {
  id: string
}

export interface UseAbijaChatReturn {
  /** Hydration from GET /api/businesses/{id}/state, or null before the first fetch. */
  state: WorkspaceState | null
  /** The resume response for the active conversation, or null. */
  conversation: AbijaConversation | null
  /** Pending approvals from the workspace state. */
  pendingApprovals: ApprovalItem[]
  /** Recent approvals from the workspace state. */
  recentApprovals: ApprovalItem[]
  /** Retry a failed approval execution by id. */
  retry: (approvalId: string) => void
  /** Send a chat message over the WebSocket (legacy-compat shim). */
  sendMessage: (text: string) => void

  // ---- Legacy return fields (deprecated; workspace rewrite will drop these) ----
  messages: ChatMessageItem[]
  streamingContent: string
  context: ExtractedBrandContext
  isThinking: boolean
  isConnected: boolean
  error: string | null
  startConversation: (initialIdea?: string, businessId?: string) => Promise<ChatResumeResponse | null>
  startNewConversation: (businessId?: string) => Promise<ChatResumeResponse | null>
  loadHistory: (convId: string) => Promise<void>
  setContext: (ctx: ExtractedBrandContext) => void
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Customer-facing copy for a failed call. Thrown errors carry internals — a
 * column name, a status line, sometimes a fragment of a stack — so the detail
 * is logged for whoever is debugging and the reader gets a stable sentence.
 *
 * `action` completes "We couldn’t ___", e.g. "load your workspace".
 */
function failureMessage(action: string, error: unknown): string {
  console.error(`[abija-chat] failed to ${action}`, error)
  return error instanceof TypeError
    ? 'We couldn’t reach the server. Check your connection and try again.'
    : `We couldn’t ${action}. Please try again.`
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useAbijaChat(opts: UseAbijaChatOptions): UseAbijaChatReturn {
  const { businessId, api, initialIdea: explicitIdea, deferResume = false, reloadToken = 0 } = opts

  // Memoized so the load effect below does not re-fire on every render when no
  // test override is provided.
  const apiLayer = React.useMemo(
    () =>
      api ?? {
        state: (id: string) => businessesApi.state(id),
        resume: (id: string, body: ChatResumeRequest) => chatApi.resume(id, body),
        wsConnect: (conversationId: string) => {
          // In the real app the workspace connects the WS via a separate
          // provider; the workspace owns the WebSocket lifecycle.
          void conversationId
        },
      },
    [api],
  )

  const [state, setState] = useState<WorkspaceState | null>(null)
  const [conversation, setConversation] = useState<AbijaConversation | null>(null)
  const [pendingApprovals, setPendingApprovals] = useState<ApprovalItem[]>([])
  const [recentApprovals, setRecentApprovals] = useState<ApprovalItem[]>([])
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([])
  const [streamingContent, setStreamingContent] = useState('')
  const [isThinking, setIsThinking] = useState(false)
  const [isConnected, setIsConnected] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The retry flag itself is not read yet; the workspace surfaces retry from
  // the approval's execution_status, so only the setter is used.
  const [, setFailedApprovalIds] = useState<Set<string>>(new Set())

  // Track whether we have already performed the first resume for this
  // businessId + initialIdea combination. This ensures initial_idea is sent
  // exactly once on a fresh session.
  const firstResumeDoneRef = useRef<boolean>(false)
  const lastBusinessIdRef = useRef<string | null>(null)
  const activeConversationIdRef = useRef<string | null>(null)
  const socketRef = useRef<WebSocket | null>(null)

  // Reset the "first resume" flag when the business changes or the explicit
  // idea changes to a fresh value.
  useEffect(() => {
    // Treat a new business as a fresh start regardless of idea.
    const businessChanged = lastBusinessIdRef.current !== null && lastBusinessIdRef.current !== businessId
    if (businessId === lastBusinessIdRef.current && !businessChanged) {
      return
    }
    lastBusinessIdRef.current = businessId
    firstResumeDoneRef.current = false
    activeConversationIdRef.current = null
  }, [businessId, explicitIdea])

  // Ordered load: GET /state  →  POST /chat/resume  →  (WS connect is owned
  // by the workspace; we call api.wsConnect here for testability only).
  useEffect(() => {
    if (!businessId) return

    let cancelled = false

    async function load() {
      try {
        // Clear a previous failure so a successful retry does not leave a stale
        // error banner next to loaded data.
        setError(null)
        const ws: WorkspaceState = await apiLayer.state(businessId)
        if (cancelled) return
        setState(ws)
        setPendingApprovals(ws.pending_approvals)
        setRecentApprovals(ws.recent_approvals)

        const hasActiveConversation = ws.active_conversation != null
        if (ws.active_conversation) {
          activeConversationIdRef.current = ws.active_conversation.id
        }

        if (deferResume && !hasActiveConversation) return

        const shouldSendIdea =
          !firstResumeDoneRef.current &&
          !hasActiveConversation &&
          explicitIdea != null &&
          explicitIdea.trim().length > 0
        const initialIdeaPayload = shouldSendIdea ? explicitIdea.trim() : null
        firstResumeDoneRef.current = true

        const res: ChatResumeResponse = await apiLayer.resume(businessId, {
          initial_idea: initialIdeaPayload,
        })
        if (cancelled) return

        setConversation({ ...res, id: res.conversation_id })
        if (res.conversation_id) {
          activeConversationIdRef.current = res.conversation_id
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(failureMessage('load your workspace', loadError))
        }
      }
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [businessId, explicitIdea, deferResume, apiLayer, reloadToken])

  useEffect(() => {
    const conversationId = conversation?.conversation_id
    if (!conversationId) {
      setIsConnected(false)
      return
    }
    const activeConversationId: string = conversationId

    let cancelled = false
    let socket: WebSocket | null = null
    setIsConnected(false)
    setError(null)
    setChatMessages(
      conversation.greeting
        ? [{
            id: `init-abija-${conversationId}`,
            role: 'assistant',
            content: conversation.greeting,
            createdAt: new Date().toISOString(),
          }]
        : [],
    )
    setStreamingContent('')

    if (api) {
      apiLayer.wsConnect(conversationId)
      return () => {
        cancelled = true
      }
    }

    async function connect() {
      const session = await getSession()
      if (cancelled) return
      const accessToken = session?.accessToken
      if (typeof accessToken !== 'string' || accessToken.length === 0) {
        throw new Error('Your session expired. Sign in again to chat with Abija.')
      }

      const apiBase = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000'
      const socketUrl = new URL(`/api/chat/${encodeURIComponent(activeConversationId)}`, apiBase)
      socketUrl.protocol = socketUrl.protocol === 'https:' ? 'wss:' : 'ws:'
      socketUrl.searchParams.set('token', accessToken)

      socket = new WebSocket(socketUrl)
      socketRef.current = socket

      socket.addEventListener('message', (event) => {
        let payload: {
          type?: string
          content?: string
          context?: Record<string, unknown>
          detail?: string
        }
        try {
          payload = JSON.parse(String(event.data))
        } catch {
          setError('Abija returned an unreadable response. Please try again.')
          setIsThinking(false)
          return
        }

        if (payload.type === 'ready') {
          setIsConnected(true)
          setError(null)
          return
        }
        if (payload.type === 'chunk') {
          setIsThinking(true)
          setStreamingContent((current) => current + (payload.content ?? ''))
          return
        }
        if (payload.type === 'done') {
          const content = payload.content ?? ''
          if (content) {
            setChatMessages((current) => [
              ...current,
              {
                id: `abija-${Date.now()}`,
                role: 'assistant',
                content,
                createdAt: new Date().toISOString(),
              },
            ])
          }
          setConversation((current) =>
            current && payload.context
              ? { ...current, context: payload.context }
              : current,
          )
          setStreamingContent('')
          setIsThinking(false)
          setError(null)
          return
        }
        if (payload.type === 'error') {
          setError(payload.detail ?? 'Abija could not reply. Please try again.')
          setStreamingContent('')
          setIsThinking(false)
        }
      })

      socket.addEventListener('error', () => {
        if (!cancelled) {
          setIsConnected(false)
          setError('Abija could not connect. Check the API and try again.')
          setIsThinking(false)
        }
      })

      socket.addEventListener('close', (event) => {
        if (!cancelled) {
          setIsConnected(false)
          if (event.code !== 1000) {
            setError(event.reason || 'Abija disconnected. Reload the workspace to reconnect.')
          }
          setIsThinking(false)
        }
        if (socketRef.current === socket) socketRef.current = null
      })
    }

    void connect().catch((connectionError: unknown) => {
      if (!cancelled) {
        setError(failureMessage('connect to Abija', connectionError))
      }
    })

    return () => {
      cancelled = true
      socket?.close(1000, 'Workspace changed')
      if (socketRef.current === socket) socketRef.current = null
    }
  }, [api, apiLayer, conversation?.conversation_id, conversation?.greeting])

  // Reset first-resume flag when the explicit idea changes to a new non-empty
  // value while the business is the same — this allows ?idea= editing to
  // re-trigger a fresh-session send only if there's still no active
  // conversation. In practice the workspace passes the idea once; this branch
  // is a safety net.
  useEffect(() => {
    if (explicitIdea == null || explicitIdea.trim().length === 0) return
    // Only reset if we have no active conversation right now.
    if (activeConversationIdRef.current == null) {
      firstResumeDoneRef.current = false
    }
  }, [explicitIdea])

  const retry = useCallback(
    (approvalId: string) => {
      setFailedApprovalIds((prev) => new Set(prev).add(approvalId))
      // The real retry hits a separate approve/reject endpoint; here we raise
      // the flag so the workspace can surface a retry affordance. The actual
      // HTTP call lives in the workspace action handlers.
    },
    [],
  )

  // Legacy chat-stream fields derived from the resume response / state.
  // The workspace currently renders these; the rewrite will switch to the
  // conversation greeting + WS-driven messages instead.
  const messages = chatMessages
  const context: ExtractedBrandContext = React.useMemo(
    () => ({
      conversation_stage: 'greeting',
      business_name: state?.business?.name ?? undefined,
      ready_to_generate: false,
      ...(conversation?.context ?? {}),
    }),
    [state?.business?.name, conversation?.context],
  )
  const startConversation = useCallback(
    async (initialIdea?: string, businessId?: string): Promise<ChatResumeResponse | null> => {
      // Legacy compat: delegate to resume for the current business. When an
      // explicit business id is supplied we only use it to decide the idea
      // payload; the hook itself is already keyed to opts.businessId.
      const targetBusiness = businessId ?? opts.businessId
      // Never re-send an initial idea once a conversation already exists
      // (including when a fresh /state + resume returned an existing one).
      const alreadyActive =
        activeConversationIdRef.current != null || conversation != null
      const idea =
        !alreadyActive && initialIdea?.trim().length ? initialIdea.trim() : null
      try {
        const res = await apiLayer.resume(targetBusiness, { initial_idea: idea ?? null })
        firstResumeDoneRef.current = true
        setConversation({ ...res, id: res.conversation_id })
        if (res.conversation_id) {
          activeConversationIdRef.current = res.conversation_id
        }
        return res
      } catch (conversationError) {
        setError(failureMessage('start the conversation', conversationError))
        return null
      }
    },
    [apiLayer, opts.businessId, conversation],
  )

  const startNewConversation = useCallback(
    async (businessId?: string): Promise<ChatResumeResponse | null> => {
      const targetBusiness = businessId ?? opts.businessId
      try {
        const res = await apiLayer.resume(targetBusiness, {
          initial_idea: null,
          start_new: true,
        })
        firstResumeDoneRef.current = true
        activeConversationIdRef.current = res.conversation_id
        setConversation({ ...res, id: res.conversation_id })
        setError(null)
        return res
      } catch (conversationError) {
        setError(failureMessage('start a new brief', conversationError))
        return null
      }
    },
    [apiLayer, opts.businessId],
  )

  const loadHistory = useCallback(async (convId: string) => {
    // Legacy compat: there is no separate history endpoint in the new contract.
    // Treat the active conversation as loaded.
    if (conversation?.conversation_id === convId) return
    // No-op in the new contract; the workspace should use state.active_conversation.
  }, [conversation?.conversation_id])

  const setContext = useCallback(() => {
    // Legacy compat shim; real context comes from the resume response + WS.
  }, [])

  const sendMessage = useCallback((text: string) => {
    const content = text.trim()
    if (!content) return

    const socket = socketRef.current
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setError('Abija is not connected yet. Wait for the connection and try again.')
      return
    }

    try {
      socket.send(JSON.stringify({ content }))
      setChatMessages((current) => [
        ...current,
        {
          id: `customer-${Date.now()}`,
          role: 'customer',
          content,
          createdAt: new Date().toISOString(),
        },
      ])
      setStreamingContent('')
      setIsThinking(true)
      setError(null)
    } catch (sendError) {
      setIsThinking(false)
      setError(failureMessage('send that message', sendError))
    }
  }, [])

  return {
    state,
    conversation,
    pendingApprovals,
    recentApprovals,
    retry,
    sendMessage,
    messages,
    streamingContent,
    context,
    isThinking,
    isConnected,
    error,
    startConversation,
    startNewConversation,
    loadHistory,
    setContext,
  }
}
