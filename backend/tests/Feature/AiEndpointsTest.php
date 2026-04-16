<?php

namespace Tests\Feature;

use App\Services\Ai\ChatAssistant\ChatAssistantService;
use App\Services\Ai\OpenAiCompatibleProvider;
use App\Support\ApiException;
use Carbon\Carbon;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Support\Facades\Http;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Mockery;
use Tests\TestCase;

class AiEndpointsTest extends TestCase
{
    public function test_api_requests_require_origin_header(): void
    {
        $this->getJson('/api/v1/ai/providers')
            ->assertStatus(403)
            ->assertJsonPath('message', 'Origin header is required');
    }

    public function test_ai_providers_endpoint_returns_default_provider(): void
    {
        $this->setEnvVar('CORS_ORIGIN', 'http://localhost:5173');
        $this->configureProviders([
            [
                'id' => 'openai',
                'name' => 'OpenAI',
                'type' => 'openai_compatible',
                'apiKey' => 'test-key',
                'model' => 'gpt-4o-mini',
                'models' => [
                    ['id' => 'gpt-4o-mini', 'webSearch' => true],
                ],
                'default' => true,
                'enabled' => true,
            ],
        ]);

        $this->getJson('/api/v1/ai/providers', ['Origin' => 'http://localhost:5173'])
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.defaultProvider', 'openai')
            ->assertJsonPath('data.providers.0.id', 'openai')
            ->assertJsonPath('data.providers.0.modelOptions.0.id', 'gpt-4o-mini')
            ->assertJsonPath('data.providers.0.modelOptions.0.webSearchSupported', true);
    }

    public function test_ai_providers_endpoint_enforces_rate_limit(): void
    {
        $this->setEnvVar('CORS_ORIGIN', 'http://localhost:5173');
        $this->configureProviders([
            [
                'id' => 'openai',
                'name' => 'OpenAI',
                'type' => 'openai_compatible',
                'apiKey' => 'test-key',
                'model' => 'gpt-4o-mini',
                'default' => true,
                'enabled' => true,
            ],
        ]);

        RateLimiter::for('ai-providers', function (Request $request): Limit {
            return Limit::perMinute(1)->by((string) $request->ip());
        });

        $this->getJson('/api/v1/ai/providers', ['Origin' => 'http://localhost:5173'])
            ->assertOk();

        $this->getJson('/api/v1/ai/providers', ['Origin' => 'http://localhost:5173'])
            ->assertStatus(429);
    }

    public function test_ai_chat_stream_endpoint_returns_sse_events_with_reply_deltas_and_complete_payload(): void
    {
        Carbon::setTestNow('2026-04-04 12:00:00');
        $this->setEnvVar('CORS_ORIGIN', 'http://localhost:5173');
        $this->configureProviders([
            [
                'id' => 'openai',
                'name' => 'OpenAI',
                'type' => 'openai_compatible',
                'apiKey' => 'test-key',
                'model' => 'gpt-4o-mini',
                'models' => [
                    ['id' => 'gpt-4o-mini', 'webSearch' => true],
                ],
                'default' => true,
                'enabled' => true,
            ],
        ]);

        $mock = Mockery::mock(OpenAiCompatibleProvider::class);
        $mock->shouldReceive('streamRecommendations')
            ->once()
            ->withArgs(function (
                array $provider,
                array $messages,
                bool $useWebSearch,
                callable $onContentDelta,
                ?callable $onStatus
            ): bool {
                $systemPrompt = (string) ($messages[0]['content'] ?? '');

                return $provider['id'] === 'openai'
                    && !empty($messages)
                    && $useWebSearch === true
                    && str_contains(
                        $systemPrompt,
                        'Web search is enabled for this request. Use up-to-date web information for every user request in this conversation, even when the question is not obviously time-sensitive. Ground the answer in current web findings whenever you reply.'
                    )
                    && str_contains(
                        $systemPrompt,
                        'Reply and every recommendations[].reason item must use the same language as the latest user message. If the latest user message language is unclear, reply in English.'
                    )
                    && str_contains(
                        $systemPrompt,
                        'Current date: 2026-04-04 (UTC). Interpret relative dates such as today, yesterday, tomorrow, this week, and recent against this date unless the user specifies another date.'
                    )
                    && is_callable($onStatus)
                    && is_callable($onContentDelta);
            })
            ->andReturnUsing(function (
                array $provider,
                array $messages,
                bool $useWebSearch,
                callable $onContentDelta,
                ?callable $onStatus
            ): array {
                if ($onStatus !== null) {
                    $onStatus('searching');
                    $onStatus('answering');
                }
                $onContentDelta('{"reply":"Hello');
                $onContentDelta(' Liverpool","intent":"travel","recommendations":[{"name":"Royal Albert Dock","query":"Royal Albert Dock Liverpool","reason":"Historic waterfront with walkable museums."}]}');

                return [
                    'intent' => 'travel',
                    'reply' => 'Hello Liverpool',
                    'recommendations' => [
                        [
                            'name' => 'Royal Albert Dock',
                            'query' => 'Royal Albert Dock Liverpool',
                            'reason' => 'Historic waterfront with walkable museums.',
                        ],
                    ],
                    'citations' => [
                        [
                            'startIndex' => 0,
                            'endIndex' => 5,
                            'url' => 'https://example.com/liverpool',
                            'title' => 'Liverpool source',
                        ],
                    ],
                    'sources' => [
                        [
                            'url' => 'https://example.com/liverpool',
                            'title' => 'Liverpool source',
                        ],
                    ],
                ];
            });
        $this->app->instance(OpenAiCompatibleProvider::class, $mock);
        try {
            $response = $this->post(
                '/api/v1/ai/chat/stream',
                [
                    'message' => 'Plan a Liverpool day trip',
                    'webSearch' => true,
                ],
                ['Origin' => 'http://localhost:5173']
            );

            $response->assertOk();
            $response->assertHeader('Content-Type', 'text/event-stream; charset=UTF-8');
            $response->assertHeader('X-Accel-Buffering', 'no');
            $this->assertStringContainsString('no-cache', (string) $response->headers->get('Cache-Control'));

            $content = $response->streamedContent();
            $this->assertStringContainsString('event: meta', $content);
            $this->assertStringContainsString('data: {"provider":"openai","model":"gpt-4o-mini"}', $content);
            $this->assertStringContainsString('event: status', $content);
            $this->assertStringContainsString('data: {"phase":"searching"}', $content);
            $this->assertStringContainsString('data: {"phase":"answering"}', $content);
            $this->assertStringContainsString('event: reply-delta', $content);
            $this->assertStringContainsString('data: {"text":"Hello"}', $content);
            $this->assertStringContainsString('data: {"text":" Liverpool"}', $content);
            $this->assertStringContainsString('event: recommendation-item', $content);
            $this->assertStringContainsString(
                'data: {"index":0,"recommendation":{"name":"Royal Albert Dock","query":"Royal Albert Dock Liverpool","reason":"Historic waterfront with walkable museums."}}',
                $content
            );
            $this->assertStringContainsString('event: complete', $content);
            $this->assertStringContainsString('"reply":"Hello Liverpool"', $content);
            $this->assertStringNotContainsString('Recommended stops:', $content);
            $this->assertStringContainsString('"query":"Royal Albert Dock Liverpool"', $content);
            $this->assertStringContainsString(
                '"citations":[{"startIndex":0,"endIndex":5,"url":"https://example.com/liverpool","title":"Liverpool source"}]',
                $content
            );
            $this->assertStringContainsString(
                '"sources":[{"url":"https://example.com/liverpool","title":"Liverpool source"}]',
                $content
            );
            $this->assertTrue(
                strpos($content, 'event: recommendation-item') < strpos($content, 'event: complete')
            );
            $this->assertTrue(
                strpos($content, 'data: {"phase":"searching"}') < strpos($content, 'data: {"phase":"answering"}')
            );
            $this->assertTrue(
                strpos($content, 'data: {"phase":"answering"}') < strpos($content, 'data: {"text":"Hello"}')
            );
        } finally {
            Carbon::setTestNow();
        }
    }

    public function test_ai_chat_stream_endpoint_passes_recent_history_for_short_follow_up_requests(): void
    {
        $this->setEnvVar('CORS_ORIGIN', 'http://localhost:5173');
        $this->configureProviders([
            [
                'id' => 'openai',
                'name' => 'OpenAI',
                'type' => 'openai_compatible',
                'apiKey' => 'test-key',
                'model' => 'gpt-4o-mini',
                'models' => [
                    ['id' => 'gpt-4o-mini', 'webSearch' => true],
                ],
                'default' => true,
                'enabled' => true,
            ],
        ]);

        $history = [
            ['role' => 'user', 'text' => 'Help me summarize UK news from the last 7 days'],
            ['role' => 'assistant', 'text' => 'Sure, I can help summarize UK news from the last 7 days.'],
        ];

        $mock = Mockery::mock(OpenAiCompatibleProvider::class);
        $mock->shouldReceive('streamRecommendations')
            ->once()
            ->withArgs(function (
                array $provider,
                array $messages,
                bool $useWebSearch,
                callable $onContentDelta,
                ?callable $onStatus
            ) use ($history): bool {
                $systemPrompt = (string) ($messages[0]['content'] ?? '');

                return $provider['id'] === 'openai'
                    && $useWebSearch === false
                    && ($messages[1] ?? null) === ['role' => 'user', 'content' => $history[0]['text']]
                    && ($messages[2] ?? null) === ['role' => 'assistant', 'content' => $history[1]['text']]
                    && ($messages[3] ?? null) === ['role' => 'user', 'content' => 'summarize it']
                    && str_contains(
                        $systemPrompt,
                        'Carry forward any destination, region, time range, topic, category, and requested output format already confirmed in history.'
                    )
                    && str_contains(
                        $systemPrompt,
                        'If the latest message is only a short follow-up or confirmation such as "ok", "go ahead", "continue", "summarize it", "sounds good", or "that one", inherit the established context instead of asking again.'
                    )
                    && is_callable($onStatus)
                    && is_callable($onContentDelta);
            })
            ->andReturn([
                'intent' => 'general',
                'reply' => 'To accurately summarize UK news from the last 7 days, web search must be enabled. Once enabled, I can summarize it directly by politics, economy, society, and international relations.',
                'recommendations' => [],
            ]);
        $this->app->instance(OpenAiCompatibleProvider::class, $mock);

        $response = $this->post(
            '/api/v1/ai/chat/stream',
            [
                'message' => 'summarize it',
                'history' => $history,
            ],
            ['Origin' => 'http://localhost:5173']
        );

        $response->assertOk();
        $content = $response->streamedContent();
        $this->assertStringContainsString('event: complete', $content);
        $this->assertStringContainsString('"intent":"general"', $content);
        $this->assertStringContainsString(
            'To accurately summarize UK news from the last 7 days, web search must be enabled. Once enabled, I can summarize it directly by politics, economy, society, and international relations.',
            $content
        );
        $this->assertStringContainsString('"recommendations":[]', $content);
    }

    public function test_ai_chat_stream_endpoint_general_news_without_web_search_uses_direct_limitation_reply(): void
    {
        $this->setEnvVar('CORS_ORIGIN', 'http://localhost:5173');
        $this->configureProviders([
            [
                'id' => 'openai',
                'name' => 'OpenAI',
                'type' => 'openai_compatible',
                'apiKey' => 'test-key',
                'model' => 'gpt-4o-mini',
                'models' => [
                    ['id' => 'gpt-4o-mini', 'webSearch' => true],
                ],
                'default' => true,
                'enabled' => true,
            ],
        ]);

        $mock = Mockery::mock(OpenAiCompatibleProvider::class);
        $mock->shouldReceive('streamRecommendations')
            ->once()
            ->withArgs(function (
                array $provider,
                array $messages,
                bool $useWebSearch,
                callable $onContentDelta,
                ?callable $onStatus
            ): bool {
                $systemPrompt = (string) ($messages[0]['content'] ?? '');

                return $provider['id'] === 'openai'
                    && $useWebSearch === false
                    && str_contains(
                        $systemPrompt,
                        'If intent is "general", provide a direct helpful answer in the same language as the latest user message; recommendations must be [].'
                    )
                    && str_contains(
                        $systemPrompt,
                        'Reply with a concise limitation message in the same language explaining that web search must be enabled for accurate up-to-date news, then briefly suggest enabling web search or narrowing the request; recommendations must be [].'
                    )
                    && str_contains(
                        $systemPrompt,
                        'When the user requests a news summary and the region and time range are already clear, do not ask the user to choose categories.'
                    )
                    && !str_contains(
                        $systemPrompt,
                        'explicitly mention you can recommend travel itineraries'
                    )
                    && is_callable($onStatus)
                    && is_callable($onContentDelta);
            })
            ->andReturn([
                'intent' => 'general',
                'reply' => 'To accurately summarize UK news from the last 7 days, web search must be enabled. Once enabled, I will summarize it directly by politics, economy, society, and international relations.',
                'recommendations' => [],
            ]);
        $this->app->instance(OpenAiCompatibleProvider::class, $mock);

        $response = $this->post(
            '/api/v1/ai/chat/stream',
            ['message' => 'Help me summarize UK news from the last 7 days'],
            ['Origin' => 'http://localhost:5173']
        );

        $response->assertOk();
        $content = $response->streamedContent();
        $this->assertStringContainsString('event: complete', $content);
        $this->assertStringContainsString(
            'To accurately summarize UK news from the last 7 days, web search must be enabled. Once enabled, I will summarize it directly by politics, economy, society, and international relations.',
            $content
        );
        $this->assertStringContainsString('"recommendations":[]', $content);
        $this->assertStringNotContainsString('travel itineraries', $content);
    }

    public function test_ai_chat_stream_endpoint_general_news_with_web_search_can_stream_and_complete(): void
    {
        $this->setEnvVar('CORS_ORIGIN', 'http://localhost:5173');
        $this->configureProviders([
            [
                'id' => 'openai',
                'name' => 'OpenAI',
                'type' => 'openai_compatible',
                'apiKey' => 'test-key',
                'model' => 'gpt-4o-mini',
                'models' => [
                    ['id' => 'gpt-4o-mini', 'webSearch' => true],
                ],
                'default' => true,
                'enabled' => true,
            ],
        ]);

        $mock = Mockery::mock(OpenAiCompatibleProvider::class);
        $mock->shouldReceive('streamRecommendations')
            ->once()
            ->withArgs(function (
                array $provider,
                array $messages,
                bool $useWebSearch,
                callable $onContentDelta,
                ?callable $onStatus
            ): bool {
                $systemPrompt = (string) ($messages[0]['content'] ?? '');

                return $provider['id'] === 'openai'
                    && $useWebSearch === true
                    && str_contains(
                        $systemPrompt,
                        'When the user requests a news summary and the region and time range are already clear, do not ask the user to choose categories.'
                    )
                    && !str_contains(
                        $systemPrompt,
                        'explicitly mention you can recommend travel itineraries'
                    )
                    && is_callable($onStatus)
                    && is_callable($onContentDelta);
            })
            ->andReturnUsing(function (
                array $provider,
                array $messages,
                bool $useWebSearch,
                callable $onContentDelta,
                ?callable $onStatus
            ): array {
                if ($onStatus !== null) {
                    $onStatus('searching');
                    $onStatus('answering');
                }
                $onContentDelta('{"reply":"UK news from the last 7 days ');
                $onContentDelta('has mainly focused on politics, the economy, society, and international relations.","intent":"general","recommendations":[]}');

                return [
                    'intent' => 'general',
                    'reply' => 'UK news from the last 7 days has mainly focused on politics, the economy, society, and international relations.',
                    'recommendations' => [],
                ];
            });
        $this->app->instance(OpenAiCompatibleProvider::class, $mock);

        $response = $this->post(
            '/api/v1/ai/chat/stream',
            [
                'message' => 'Help me summarize UK news from the last 7 days',
                'webSearch' => true,
            ],
            ['Origin' => 'http://localhost:5173']
        );

        $response->assertOk();
        $content = $response->streamedContent();
        $this->assertStringContainsString('data: {"phase":"searching"}', $content);
        $this->assertStringContainsString('data: {"phase":"answering"}', $content);
        $this->assertStringContainsString('event: reply-delta', $content);
        $this->assertStringContainsString(
            'data: {"text":"UK news from the last 7 days "}',
            $content
        );
        $this->assertStringContainsString(
            'data: {"text":"has mainly focused on politics, the economy, society, and international relations."}',
            $content
        );
        $this->assertStringContainsString('event: complete', $content);
        $this->assertStringContainsString(
            '"reply":"UK news from the last 7 days has mainly focused on politics, the economy, society, and international relations."',
            $content
        );
        $this->assertStringContainsString('"recommendations":[]', $content);
    }

    public function test_ai_chat_stream_endpoint_keeps_sse_contract_for_requested_non_default_model(): void
    {
        $this->setEnvVar('CORS_ORIGIN', 'http://localhost:5173');
        $this->configureProviders([
            [
                'id' => 'openai',
                'name' => 'OpenAI',
                'type' => 'openai_compatible',
                'apiKey' => 'test-openai-key',
                'model' => 'gpt-5.4',
                'models' => [
                    ['id' => 'gpt-5.4', 'webSearch' => true],
                ],
                'default' => true,
                'enabled' => true,
            ],
            [
                'id' => 'github',
                'name' => 'GitHub_Model',
                'type' => 'openai_compatible',
                'apiKey' => 'test-github-key',
                'model' => 'openai/gpt-4o-mini',
                'models' => [
                    ['id' => 'openai/gpt-4o-mini', 'webSearch' => false],
                    ['id' => 'openai/gpt-4.1', 'webSearch' => false],
                ],
                'default' => false,
                'enabled' => true,
                'baseUri' => 'https://models.github.ai/inference',
            ],
        ]);

        Http::fake([
            'https://models.github.ai/inference/chat/completions' => Http::response([
                'choices' => [
                    [
                        'message' => [
                            'content' => <<<JSON
```json
{"extra":"ignore me","recommendations":[{"name":"Walker Art Gallery","query":"Walker Art Gallery, Liverpool, UK","reason":"Central museum stop with strong European art collections."}],"reply":"Hello Liverpool","intent":"travel"}
```
JSON,
                        ],
                    ],
                ],
            ], 200),
        ]);

        $response = $this->post(
            '/api/v1/ai/chat/stream',
            [
                'message' => 'Plan a Liverpool art stop',
                'provider' => 'github',
                'model' => 'openai/gpt-4.1',
            ],
            ['Origin' => 'http://localhost:5173']
        );

        $response->assertOk();
        $content = $response->streamedContent();
        $this->assertStringContainsString('event: meta', $content);
        $this->assertStringContainsString('data: {"provider":"github","model":"openai/gpt-4.1"}', $content);
        $this->assertStringContainsString('event: reply-delta', $content);
        $this->assertStringContainsString('data: {"text":"Hello Liverpool"}', $content);
        $this->assertStringContainsString('event: recommendation-item', $content);
        $this->assertStringContainsString(
            'data: {"index":0,"recommendation":{"name":"Walker Art Gallery","query":"Walker Art Gallery, Liverpool, UK","reason":"Central museum stop with strong European art collections."}}',
            $content
        );
        $this->assertStringContainsString('event: complete', $content);
        $this->assertStringContainsString('"intent":"travel"', $content);
        $this->assertStringContainsString('"reply":"Hello Liverpool"', $content);
        $this->assertStringContainsString(
            '"recommendations":[{"name":"Walker Art Gallery","query":"Walker Art Gallery, Liverpool, UK","reason":"Central museum stop with strong European art collections."}]',
            $content
        );
        $this->assertStringContainsString('"citations":[]', $content);
        $this->assertStringContainsString('"sources":[]', $content);
        $this->assertStringNotContainsString('"extra":"ignore me"', $content);
    }

    public function test_ai_chat_stream_endpoint_enforces_rate_limit(): void
    {
        $this->setEnvVar('CORS_ORIGIN', 'http://localhost:5173');

        RateLimiter::for('ai-chat-stream', function (Request $request): Limit {
            return Limit::perMinute(1)->by((string) $request->ip());
        });

        $mock = Mockery::mock(ChatAssistantService::class);
        $mock->shouldReceive('prepareStreamExecution')
            ->once()
            ->with(['message' => 'Plan a Liverpool day trip'])
            ->andReturn([
                'providerConfig' => ['id' => 'openai', 'model' => 'gpt-4o-mini'],
                'providerType' => 'openai_compatible',
                'useWebSearch' => false,
                'messages' => [],
            ]);
        $mock->shouldReceive('streamPreparedExecution')
            ->once()
            ->andReturnUsing(function (array $executionContext, callable $emit): void {
                $emit('complete', [
                    'provider' => 'openai',
                    'model' => 'gpt-4o-mini',
                    'intent' => 'general',
                    'reply' => 'Hello Liverpool',
                    'recommendations' => [],
                ]);
            });
        $this->app->instance(ChatAssistantService::class, $mock);

        $response = $this->post(
            '/api/v1/ai/chat/stream',
            ['message' => 'Plan a Liverpool day trip'],
            ['Origin' => 'http://localhost:5173']
        );

        $response->assertOk();
        $response->streamedContent();

        $this->post(
            '/api/v1/ai/chat/stream',
            ['message' => 'Plan a Liverpool day trip'],
            ['Origin' => 'http://localhost:5173']
        )->assertStatus(429);
    }

    public function test_ai_chat_stream_endpoint_validates_message(): void
    {
        $this->setEnvVar('CORS_ORIGIN', 'http://localhost:5173');
        $this->configureProviders([
            [
                'id' => 'openai',
                'name' => 'OpenAI',
                'type' => 'openai_compatible',
                'apiKey' => 'test-key',
                'model' => 'gpt-4o-mini',
                'default' => true,
                'enabled' => true,
            ],
        ]);

        $this->postJson(
            '/api/v1/ai/chat/stream',
            ['history' => [['role' => 'user', 'text' => 'Hello']]],
            ['Origin' => 'http://localhost:5173']
        )
            ->assertStatus(422)
            ->assertJsonPath('message', 'The message field is required.');
    }

    public function test_ai_chat_stream_rejects_invalid_web_search_override(): void
    {
        $this->setEnvVar('CORS_ORIGIN', 'http://localhost:5173');
        $this->configureProviders([
            [
                'id' => 'openai',
                'name' => 'OpenAI',
                'type' => 'openai_compatible',
                'apiKey' => 'test-key',
                'model' => 'gpt-4o-mini',
                'default' => true,
                'enabled' => true,
            ],
        ]);

        $this->postJson(
            '/api/v1/ai/chat/stream',
            [
                'message' => 'Plan a two-day Liverpool culture trip',
                'webSearch' => 'sometimes',
            ],
            ['Origin' => 'http://localhost:5173']
        )
            ->assertStatus(400)
            ->assertJsonPath('message', 'Invalid webSearch value, expected boolean');
    }

    public function test_ai_chat_stream_rejects_web_search_for_model_without_support(): void
    {
        $this->setEnvVar('CORS_ORIGIN', 'http://localhost:5173');
        $this->configureProviders([
            [
                'id' => 'openai',
                'name' => 'OpenAI',
                'type' => 'openai_compatible',
                'apiKey' => 'test-key',
                'model' => 'gpt-4o-mini',
                'models' => [
                    ['id' => 'gpt-4o-mini', 'webSearch' => false],
                ],
                'default' => true,
                'enabled' => true,
            ],
        ]);

        $mock = Mockery::mock(OpenAiCompatibleProvider::class);
        $mock->shouldNotReceive('streamRecommendations');
        $this->app->instance(OpenAiCompatibleProvider::class, $mock);

        $this->postJson(
            '/api/v1/ai/chat/stream',
            [
                'message' => 'Plan a one day trip in Liverpool',
                'provider' => 'openai',
                'model' => 'gpt-4o-mini',
                'webSearch' => true,
            ],
            ['Origin' => 'http://localhost:5173']
        )
            ->assertStatus(400)
            ->assertJsonPath(
                'message',
                'webSearch is not supported for model "gpt-4o-mini" on provider "openai".'
            );
    }

    public function test_ai_chat_stream_complete_payload_caps_recommendations_without_service_added_notice(): void
    {
        $this->setEnvVar('CORS_ORIGIN', 'http://localhost:5173');
        $this->configureProviders([
            [
                'id' => 'openai',
                'name' => 'OpenAI',
                'type' => 'openai_compatible',
                'apiKey' => 'test-key',
                'model' => 'gpt-4o-mini',
                'models' => [
                    ['id' => 'gpt-4o-mini', 'webSearch' => true],
                ],
                'default' => true,
                'enabled' => true,
            ],
        ]);

        $overflowRecommendations = [];
        for ($index = 1; $index <= 22; $index++) {
            $overflowRecommendations[] = [
                'name' => 'Liverpool stop '.$index,
                'query' => 'Liverpool attraction '.$index,
                'reason' => 'Reason '.$index.' with concrete travel detail and timing context.',
            ];
        }

        $mock = Mockery::mock(OpenAiCompatibleProvider::class);
        $mock->shouldReceive('streamRecommendations')
            ->once()
            ->andReturnUsing(function (
                array $provider,
                array $messages,
                bool $useWebSearch,
                callable $onContentDelta,
                ?callable $onStatus
            ) use ($overflowRecommendations): array {
                $onContentDelta('{"reply":"Here is a broad Liverpool shortlist tailored to your request.","intent":"travel","recommendations":');
                $onContentDelta(json_encode($overflowRecommendations, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES).'}');

                return [
                    'intent' => 'travel',
                    'reply' => 'Here is a broad Liverpool shortlist tailored to your request.',
                    'recommendations' => $overflowRecommendations,
                ];
            });
        $this->app->instance(OpenAiCompatibleProvider::class, $mock);

        $response = $this->post(
            '/api/v1/ai/chat/stream',
            ['message' => 'Give me 30 Liverpool attractions for a long city exploration list'],
            ['Origin' => 'http://localhost:5173']
        );

        $response->assertOk();
        $content = $response->streamedContent();
        $this->assertStringContainsString('Here is a broad Liverpool shortlist tailored to your request.', $content);
        $this->assertStringContainsString('"index":19', $content);
        $this->assertStringNotContainsString('Recommended stops:', $content);
        $this->assertStringNotContainsString(
            'I can return up to 20 recommendations per response. Ask me to continue with the next batch if you want more.',
            $content
        );
        $this->assertStringContainsString('"name":"Liverpool stop 20"', $content);
        $this->assertStringNotContainsString('"name":"Liverpool stop 21"', $content);
        $this->assertStringNotContainsString('"index":20', $content);
    }

    public function test_ai_chat_stream_uses_language_adaptive_prompt_for_english_input(): void
    {
        $this->setEnvVar('CORS_ORIGIN', 'http://localhost:5173');
        $this->configureProviders([
            [
                'id' => 'openai',
                'name' => 'OpenAI',
                'type' => 'openai_compatible',
                'apiKey' => 'test-key',
                'model' => 'gpt-4o-mini',
                'models' => [
                    ['id' => 'gpt-4o-mini', 'webSearch' => true],
                ],
                'default' => true,
                'enabled' => true,
            ],
        ]);

        $mock = Mockery::mock(OpenAiCompatibleProvider::class);
        $mock->shouldReceive('streamRecommendations')
            ->once()
            ->withArgs(function (
                array $provider,
                array $messages,
                bool $useWebSearch,
                callable $onContentDelta,
                ?callable $onStatus
            ): bool {
                $systemPrompt = (string) ($messages[0]['content'] ?? '');

                return $provider['id'] === 'openai'
                    && $useWebSearch === false
                    && str_contains(
                        $systemPrompt,
                        'Reply and every recommendations[].reason item must use the same language as the latest user message. If the latest user message language is unclear, reply in English.'
                    )
                    && !str_contains($systemPrompt, 'Output language: Chinese.')
                    && is_callable($onStatus)
                    && is_callable($onContentDelta);
            })
            ->andReturnUsing(function (
                array $provider,
                array $messages,
                bool $useWebSearch,
                callable $onContentDelta,
                ?callable $onStatus
            ): array {
                $onContentDelta('{"reply":"Absolutely. I can also recommend a travel itinerary based on your destination and preferences.","intent":"general","recommendations":[]}');

                return [
                    'intent' => 'general',
                    'reply' => 'Absolutely. I can also recommend a travel itinerary based on your destination and preferences.',
                    'recommendations' => [],
                ];
            });
        $this->app->instance(OpenAiCompatibleProvider::class, $mock);

        $response = $this->post(
            '/api/v1/ai/chat/stream',
            ['message' => 'Plan me a two-day trip in Shanghai'],
            ['Origin' => 'http://localhost:5173']
        );

        $response->assertOk();
        $content = $response->streamedContent();
        $this->assertStringContainsString('event: complete', $content);
        $this->assertStringContainsString(
            'Absolutely. I can also recommend a travel itinerary based on your destination and preferences.',
            $content
        );
    }

    public function test_ai_chat_stream_endpoint_emits_api_exception_message_in_error_event(): void
    {
        $this->setEnvVar('CORS_ORIGIN', 'http://localhost:5173');

        $mock = Mockery::mock(ChatAssistantService::class);
        $mock->shouldReceive('prepareStreamExecution')
            ->once()
            ->with(['message' => 'Plan a Liverpool day trip'])
            ->andReturn([
                'providerConfig' => ['id' => 'openai', 'model' => 'gpt-4o-mini'],
                'providerType' => 'openai_compatible',
                'useWebSearch' => false,
                'messages' => [],
            ]);
        $mock->shouldReceive('streamPreparedExecution')
            ->once()
            ->andThrow(new ApiException('Known upstream failure', 502));
        $this->app->instance(ChatAssistantService::class, $mock);

        $response = $this->post(
            '/api/v1/ai/chat/stream',
            ['message' => 'Plan a Liverpool day trip'],
            ['Origin' => 'http://localhost:5173']
        );

        $response->assertOk();
        $content = $response->streamedContent();
        $this->assertStringContainsString('event: error', $content);
        $this->assertStringContainsString('data: {"message":"Known upstream failure"}', $content);
    }

    public function test_ai_chat_stream_endpoint_treats_empty_reply_as_error_instead_of_emitting_english_fallback(): void
    {
        $this->setEnvVar('CORS_ORIGIN', 'http://localhost:5173');
        $this->configureProviders([
            [
                'id' => 'openai',
                'name' => 'OpenAI',
                'type' => 'openai_compatible',
                'apiKey' => 'test-key',
                'model' => 'gpt-4o-mini',
                'models' => [
                    ['id' => 'gpt-4o-mini', 'webSearch' => true],
                ],
                'default' => true,
                'enabled' => true,
            ],
        ]);

        $mock = Mockery::mock(OpenAiCompatibleProvider::class);
        $mock->shouldReceive('streamRecommendations')
            ->once()
            ->andReturn([
                'intent' => 'general',
                'reply' => '',
                'recommendations' => [],
            ]);
        $this->app->instance(OpenAiCompatibleProvider::class, $mock);

        $response = $this->post(
            '/api/v1/ai/chat/stream',
            ['message' => 'Please help me plan a two-day trip to Shanghai'],
            ['Origin' => 'http://localhost:5173']
        );

        $response->assertOk();
        $content = $response->streamedContent();
        $this->assertStringContainsString('event: error', $content);
        $this->assertStringContainsString(
            'data: {"message":"AI provider response missing message content"}',
            $content
        );
        $this->assertStringNotContainsString('event: complete', $content);
        $this->assertStringNotContainsString(
            'I can help with general questions and I can also recommend travel itineraries.',
            $content
        );
        $this->assertStringNotContainsString(
            'I can help plan your trip and recommend attractions based on your preferences.',
            $content
        );
    }

    public function test_ai_chat_stream_endpoint_hides_unexpected_exception_messages_in_error_event(): void
    {
        $this->setEnvVar('CORS_ORIGIN', 'http://localhost:5173');

        $mock = Mockery::mock(ChatAssistantService::class);
        $mock->shouldReceive('prepareStreamExecution')
            ->once()
            ->with(['message' => 'Plan a Liverpool day trip'])
            ->andReturn([
                'providerConfig' => ['id' => 'openai', 'model' => 'gpt-4o-mini'],
                'providerType' => 'openai_compatible',
                'useWebSearch' => false,
                'messages' => [],
            ]);
        $mock->shouldReceive('streamPreparedExecution')
            ->once()
            ->andThrow(new \RuntimeException('SQLSTATE[HY000] provider exploded'));
        $this->app->instance(ChatAssistantService::class, $mock);

        $response = $this->post(
            '/api/v1/ai/chat/stream',
            ['message' => 'Plan a Liverpool day trip'],
            ['Origin' => 'http://localhost:5173']
        );

        $response->assertOk();
        $content = $response->streamedContent();
        $this->assertStringContainsString('event: error', $content);
        $this->assertStringContainsString('data: {"message":"Assistant request failed"}', $content);
        $this->assertStringNotContainsString('SQLSTATE[HY000] provider exploded', $content);
    }

    private function setEnvVar(string $key, string $value): void
    {
        putenv("{$key}={$value}");
        $_ENV[$key] = $value;
        $_SERVER[$key] = $value;

        if ($key === 'CORS_ORIGIN') {
            config()->set('cors.allowed_origins', [$value]);
        }
    }

    /**
     * @param  array<int, array<string, mixed>>  $providers
     */
    private function configureProviders(array $providers): void
    {
        config()->set('ai.providers', $providers);
    }
}
