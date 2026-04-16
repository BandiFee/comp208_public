<?php

namespace Tests\Unit\Ai;

use App\Services\Ai\ChatAssistant\ChatAssistantPromptBuilder;
use PHPUnit\Framework\TestCase;

class ChatAssistantPromptBuilderTest extends TestCase
{
    public function test_system_prompt_includes_dynamic_scope_disambiguation_and_geo_anchor_rules(): void
    {
        $builder = new ChatAssistantPromptBuilder();

        $messages = $builder->buildMessages(
            'Plan a museum trip',
            [],
            false,
            20
        );
        $systemPrompt = (string) ($messages[0]['content'] ?? '');

        $this->assertStringContainsString(
            'Determine geographic scope from the latest user message and recent conversation history: city, region, or country.',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'If a place name is ambiguous across multiple locations, prefer the candidate that matches inferred geographic scope.',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'Every recommendation query must include the place name plus at least one geographic anchor',
            $systemPrompt
        );
        $this->assertStringContainsString('Never output generic queries like "Maritime Museum" alone.', $systemPrompt);
        $this->assertStringContainsString('Positive example recommendation item:', $systemPrompt);
        $this->assertStringContainsString('Negative example recommendation item (forbidden):', $systemPrompt);
    }

    public function test_system_prompt_uses_recent_history_before_clarifying_and_keeps_quality_rules(): void
    {
        $builder = new ChatAssistantPromptBuilder();

        $messages = $builder->buildMessages(
            'Recommend museums',
            [],
            false,
            20
        );
        $systemPrompt = (string) ($messages[0]['content'] ?? '');

        $this->assertStringContainsString(
            'Use the latest user message together with recent conversation history. Carry forward any destination, region, time range, topic, category, and requested output format already confirmed in history.',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'If the latest message is only a short follow-up or confirmation such as "ok", "go ahead", "continue", "summarize it", "sounds good", or "that one", inherit the established context instead of asking again.',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'Only ask one concise clarifying question when essential information is still missing after using recent conversation history. Do not ask for details that were already established earlier.',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'write reply as a natural route-style narrative in 3-5 connected sentences with smooth transitions.',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'naturally mention 2-5 representative recommendation names inside reply when helpful',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'try to mention more of the final representative recommendations inside reply so the narrative and recommendation list feel aligned.',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'avoid naming only one place while the final list contains many different stops.',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'Avoid list wording, label-style section breaks, or bullet-style sequencing inside reply.',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'Keep detailed place-specific explanation in recommendations[].reason, while reply stays focused on the overall route and natural flow.',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'It is acceptable to return fewer than 20 recommendations when confidence is limited; do not pad with weak matches.',
            $systemPrompt
        );
        $this->assertStringNotContainsString(
            'do not enumerate every recommendation name in reply',
            $systemPrompt
        );
        $this->assertStringContainsString(
            '{"reply":"string","intent":"travel|general","recommendations":[{"name":"string","query":"string","reason":"string"}]}',
            $systemPrompt
        );
    }

    public function test_system_prompt_allows_general_answers_without_forced_travel_upsell(): void
    {
        $builder = new ChatAssistantPromptBuilder();

        $messages = $builder->buildMessages(
            'Summarize recent UK news',
            [],
            false,
            20
        );
        $systemPrompt = (string) ($messages[0]['content'] ?? '');

        $this->assertStringContainsString(
            'If intent is "general", provide a direct helpful answer in the same language as the latest user message; recommendations must be [].',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'Do not add a generic reminder about travel itineraries unless the user explicitly asks for travel help or the answer genuinely needs travel-planning context.',
            $systemPrompt
        );
        $this->assertStringNotContainsString(
            'explicitly mention you can recommend travel itineraries',
            $systemPrompt
        );
    }

    public function test_system_prompt_requires_reply_language_to_follow_latest_user_message(): void
    {
        $builder = new ChatAssistantPromptBuilder();

        $messages = $builder->buildMessages(
            'Plan a short trip',
            [],
            true,
            20,
            '2026-04-04 (UTC)'
        );
        $systemPrompt = (string) ($messages[0]['content'] ?? '');

        $this->assertStringContainsString(
            'Reply and every recommendations[].reason item must use the same language as the latest user message. If the latest user message language is unclear, reply in English.',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'reply must always be non-empty and use the same language as the latest user message, or English when that language is unclear.',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'Web search is enabled for this request. Use up-to-date web information for every user request in this conversation, even when the question is not obviously time-sensitive. Ground the answer in current web findings whenever you reply.',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'Current date: 2026-04-04 (UTC). Interpret relative dates such as today, yesterday, tomorrow, this week, and recent against this date unless the user specifies another date.',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'For news or other time-sensitive requests about the latest or recent information, always use up-to-date web information and keep claims grounded to the requested time range.',
            $systemPrompt
        );
    }

    public function test_system_prompt_does_not_include_current_date_context_without_web_search(): void
    {
        $builder = new ChatAssistantPromptBuilder();

        $messages = $builder->buildMessages(
            'Plan a short trip',
            [],
            false,
            20,
            '2026-04-04 (UTC)'
        );
        $systemPrompt = (string) ($messages[0]['content'] ?? '');

        $this->assertStringNotContainsString(
            'Current date: 2026-04-04 (UTC). Interpret relative dates such as today, yesterday, tomorrow, this week, and recent against this date unless the user specifies another date.',
            $systemPrompt
        );
    }

    public function test_system_prompt_handles_time_sensitive_news_without_web_search_and_defaults_to_direct_summary(): void
    {
        $builder = new ChatAssistantPromptBuilder();

        $messages = $builder->buildMessages(
            'Summarize UK news from the past 7 days',
            [],
            false,
            20
        );
        $systemPrompt = (string) ($messages[0]['content'] ?? '');

        $this->assertStringContainsString(
            'For news or other time-sensitive requests about the latest or recent information, do not pretend the answer is current. Reply with a concise limitation message in the same language explaining that web search must be enabled for accurate up-to-date news, then briefly suggest enabling web search or narrowing the request; recommendations must be [].',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'When the user requests a news summary and the region and time range are already clear, do not ask the user to choose categories.',
            $systemPrompt
        );
        $this->assertStringContainsString(
            'Provide the summary directly and group it into 3-4 broad themes such as politics, economy, society, technology, conflict, or international relations as appropriate.',
            $systemPrompt
        );
    }

    public function test_system_prompt_keeps_query_language_flexible_without_hard_coded_language_names(): void
    {
        $builder = new ChatAssistantPromptBuilder();

        $messages = $builder->buildMessages(
            'Plan me a two-day trip in Shanghai',
            [],
            false,
            20
        );
        $systemPrompt = (string) ($messages[0]['content'] ?? '');

        $this->assertStringContainsString(
            'recommendations[].query may use the user language, the place local-language name, or another search-effective local wording; it does not need to be English.',
            $systemPrompt
        );
        $this->assertStringNotContainsString('Output language: Chinese.', $systemPrompt);
        $this->assertStringNotContainsString('written in Chinese.', $systemPrompt);
    }
}
