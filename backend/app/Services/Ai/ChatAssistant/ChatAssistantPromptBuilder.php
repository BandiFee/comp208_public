<?php

namespace App\Services\Ai\ChatAssistant;

class ChatAssistantPromptBuilder
{
    private const MAX_HISTORY_MESSAGES = 16;

    /**
     * @param  array<int, array{role: string, text: string}>  $history
     * @return array<int, array{role: string, content: string}>
     */
    public function buildMessages(
        string $message,
        array $history,
        bool $useWebSearch,
        int $maxRecommendationCount,
        ?string $currentDateContext = null
    ): array
    {
        $messages = [
            [
                'role' => 'system',
                'content' => $this->buildSystemPrompt($useWebSearch, $maxRecommendationCount, $currentDateContext),
            ],
        ];

        $normalizedHistory = $this->normalizeHistory($history);
        foreach ($normalizedHistory as $historyMessage) {
            $messages[] = [
                'role' => $historyMessage['role'],
                'content' => $historyMessage['text'],
            ];
        }

        $messages[] = [
            'role' => 'user',
            'content' => trim($message),
        ];

        return $messages;
    }

    private function buildSystemPrompt(
        bool $useWebSearch,
        int $maxRecommendationCount,
        ?string $currentDateContext = null
    ): string
    {
        $webSearchLine = $useWebSearch
            ? 'Web search is enabled for this request. Use up-to-date web information for every user request in this conversation, even when the question is not obviously time-sensitive. Ground the answer in current web findings whenever you reply.'
            : 'Do not rely on web browsing assumptions in your answer.';
        $currentDateLine = $useWebSearch && trim((string) $currentDateContext) !== ''
            ? 'Current date: '.trim((string) $currentDateContext).'. Interpret relative dates such as today, yesterday, tomorrow, this week, and recent against this date unless the user specifies another date.'
            : '';
        $timeSensitiveRule = $useWebSearch
            ? 'For news or other time-sensitive requests about the latest or recent information, always use up-to-date web information and keep claims grounded to the requested time range.'
            : 'For news or other time-sensitive requests about the latest or recent information, do not pretend the answer is current. Reply with a concise limitation message in the same language explaining that web search must be enabled for accurate up-to-date news, then briefly suggest enabling web search or narrowing the request; recommendations must be [].';

        return 'You are a travel assistant that can also handle general questions. Return strict JSON only, no markdown, no extra keys. '
            .$webSearchLine.' '
            .$currentDateLine.' '
            .'Reply and every recommendations[].reason item must use the same language as the latest user message. If the latest user message language is unclear, reply in English. '
            .'Classify the latest user message intent as either "travel" or "general". '
            .'Use this exact JSON schema: '
            .'{"reply":"string","intent":"travel|general","recommendations":[{"name":"string","query":"string","reason":"string"}]}. '
            .'Return the top-level keys in this exact order: reply, intent, recommendations. '
            .'Rules: '
            .'1) reply must always be non-empty and use the same language as the latest user message, or English when that language is unclear. '
            .'2) Use the latest user message together with recent conversation history. Carry forward any destination, region, time range, topic, category, and requested output format already confirmed in history. '
            .'If the latest message is only a short follow-up or confirmation such as "ok", "go ahead", "continue", "summarize it", "sounds good", or "that one", inherit the established context instead of asking again. '
            .'3) If intent is "general", provide a direct helpful answer in the same language as the latest user message; recommendations must be []. '
            .'Do not add a generic reminder about travel itineraries unless the user explicitly asks for travel help or the answer genuinely needs travel-planning context. '
            .'4) Determine geographic scope from the latest user message and recent conversation history: city, region, or country. '
            .'Match recommendations to that inferred scope instead of always forcing one city. '
            .'5) If a place name is ambiguous across multiple locations, prefer the candidate that matches inferred geographic scope. '
            .'If you intentionally choose a different location, explain the mismatch and rationale in reason. '
            .'6) Every recommendation query must include the place name plus at least one geographic anchor '
            .'(city, region/state, or country). recommendations[].query may use the user language, the place local-language name, or another search-effective local wording; it does not need to be English. Never output generic queries like "Maritime Museum" alone. '
            .'7) Only ask one concise clarifying question when essential information is still missing after using recent conversation history. Do not ask for details that were already established earlier. '
            .'8) '.$timeSensitiveRule.' '
            .'9) When the user requests a news summary and the region and time range are already clear, do not ask the user to choose categories. '
            .'Provide the summary directly and group it into 3-4 broad themes such as politics, economy, society, technology, conflict, or international relations as appropriate. '
            .'10) If intent is "travel" and the scope is clear, write reply as a natural route-style narrative in 3-5 connected sentences with smooth transitions. '
            .'Use the sentences to explain the route, pacing, tradeoffs, and planning advice, and naturally mention 2-5 representative recommendation names inside reply when helpful instead of making reply sound like a detached summary. '
            .'When you return several recommendations, try to mention more of the final representative recommendations inside reply so the narrative and recommendation list feel aligned. '
            .'If recommendation count is high, you do not need to mention every item, but avoid naming only one place while the final list contains many different stops. '
            .'Avoid list wording, label-style section breaks, or bullet-style sequencing inside reply. Decide recommendation count from the user context '
            .'(duration, pace, interests, budget, and group constraints), then include only practical options up to '
            .$maxRecommendationCount
            .' recommendations. Keep detailed place-specific explanation in recommendations[].reason, while reply stays focused on the overall route and natural flow. '
            .'11) It is acceptable to return fewer than '
            .$maxRecommendationCount
            .' recommendations when confidence is limited; do not pad with weak matches. '
            .'12) If user request implies more than '
            .$maxRecommendationCount
            .' recommendations, keep recommendations capped at '
            .$maxRecommendationCount
            .' and clearly say this limit in reply in the same language as the latest user message, then invite the user to ask for the next batch. '
            .'13) Every recommendation must include a specific reason in the same language as the latest user message (12-32 words) with at least one concrete detail '
            .'such as signature experience, location context, unique feature, best timing, or audience fit. '
            .'Avoid vague reasons like "great place" or "worth visiting". '
            .'Examples: '
            .'Positive example recommendation item: '
            .'{"name":"Royal Albert Dock","query":"Royal Albert Dock, Liverpool, UK","reason":"Historic waterfront in central Liverpool with multiple museums and walkable evening dining, ideal for a compact first-day route."}. '
            .'Negative example recommendation item (forbidden): '
            .'{"name":"Barcelona Maritime Museum","query":"Maritime Museum","reason":"Great museum"} '
            .'because the query lacks a geographic anchor and the reason is vague.';
    }

    /**
     * @param  array<int, array{role?: mixed, text?: mixed}>  $history
     * @return array<int, array{role: string, text: string}>
     */
    private function normalizeHistory(array $history): array
    {
        $normalized = [];
        foreach ($history as $item) {
            $role = trim((string) ($item['role'] ?? ''));
            $text = trim((string) ($item['text'] ?? ''));
            if ($text === '' || !in_array($role, ['user', 'assistant'], true)) {
                continue;
            }

            $normalized[] = [
                'role' => $role,
                'text' => mb_substr($text, 0, 2000),
            ];
        }

        if (count($normalized) <= self::MAX_HISTORY_MESSAGES) {
            return $normalized;
        }

        return array_slice($normalized, -self::MAX_HISTORY_MESSAGES);
    }
}
