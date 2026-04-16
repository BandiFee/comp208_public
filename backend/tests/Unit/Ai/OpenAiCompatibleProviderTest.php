<?php

namespace Tests\Unit\Ai;

use App\Services\Ai\OpenAiCompatibleProvider;
use App\Support\ApiException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

class OpenAiCompatibleProviderTest extends TestCase
{
    public function test_stream_recommendations_accepts_standard_json_success_response(): void
    {
        $expectedPayload = [
            'intent' => 'travel',
            'reply' => 'Hello Liverpool',
            'recommendations' => [],
            'citations' => [],
            'sources' => [],
        ];
        $emitted = [];

        Http::fake([
            '*' => Http::response([
                'choices' => [
                    [
                        'message' => [
                            'content' => json_encode($expectedPayload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                        ],
                    ],
                ],
            ], 200),
        ]);

        $provider = new OpenAiCompatibleProvider();

        $payload = $provider->streamRecommendations(
            $this->providerConfig(),
            [['role' => 'user', 'content' => 'Plan a Liverpool day trip']],
            false,
            function (string $delta) use (&$emitted): void {
                $emitted[] = $delta;
            }
        );

        $this->assertSame($expectedPayload, $payload);
        $this->assertSame(
            [json_encode($expectedPayload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)],
            $emitted
        );
        Http::assertSent(function (Request $request): bool {
            return $request->url() === 'https://example.test/v1/chat/completions'
                && $request['stream'] === true
                && $request['response_format']['type'] === 'json_object';
        });
    }

    public function test_stream_recommendations_still_collects_sse_deltas(): void
    {
        $emitted = [];

        Http::fake([
            '*' => Http::response(implode("\n\n", [
                'data: {"choices":[{"delta":{"content":"{\\"intent\\":\\"travel\\",\\"reply\\":\\"Hello"}}]}',
                'data: {"choices":[{"delta":{"content":" Liverpool\\",\\"recommendations\\":[]}"}}]}',
                'data: [DONE]',
            ]), 200, ['Content-Type' => 'text/event-stream']),
        ]);

        $provider = new OpenAiCompatibleProvider();

        $payload = $provider->streamRecommendations(
            $this->providerConfig(),
            [['role' => 'user', 'content' => 'Plan a Liverpool day trip']],
            false,
            function (string $delta) use (&$emitted): void {
                $emitted[] = $delta;
            }
        );

        $this->assertSame(
            [
                'intent' => 'travel',
                'reply' => 'Hello Liverpool',
                'recommendations' => [],
                'citations' => [],
                'sources' => [],
            ],
            $payload
        );
        $this->assertSame(
            [
                '{"intent":"travel","reply":"Hello',
                ' Liverpool","recommendations":[]}',
            ],
            $emitted
        );
    }

    public function test_stream_recommendations_falls_back_when_provider_rejects_stream_parameter(): void
    {
        $expectedPayload = [
            'intent' => 'travel',
            'reply' => 'Hello Liverpool',
            'recommendations' => [],
            'citations' => [],
            'sources' => [],
        ];
        $requestBodies = [];

        Http::fake(function (Request $request) use ($expectedPayload, &$requestBodies) {
            $requestBodies[] = $request->data();

            if (($request['stream'] ?? null) === true) {
                return Http::response([
                    'error' => [
                        'message' => 'Unknown parameter: stream',
                    ],
                ], 400);
            }

            return Http::response([
                'choices' => [
                    [
                        'message' => [
                            'content' => json_encode($expectedPayload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                        ],
                    ],
                ],
            ], 200);
        });

        $provider = new OpenAiCompatibleProvider();

        $payload = $provider->streamRecommendations(
            $this->providerConfig(),
            [['role' => 'user', 'content' => 'Plan a Liverpool day trip']]
        );

        $this->assertSame($expectedPayload, $payload);
        $this->assertCount(2, $requestBodies);
        $this->assertTrue($requestBodies[0]['stream']);
        $this->assertArrayNotHasKey('stream', $requestBodies[1]);
        $this->assertSame(['type' => 'json_object'], $requestBodies[1]['response_format']);
    }

    public function test_stream_recommendations_normalizes_chat_completion_payload_to_contract(): void
    {
        Http::fake([
            '*' => Http::response([
                'choices' => [
                    [
                        'message' => [
                            'content' => <<<JSON
Before the answer
```json
{"extra":"ignore me","recommendations":[{"name":"Royal Albert Dock","query":"Royal Albert Dock, Liverpool, UK","reason":"Historic waterfront with museums."}],"reply":"Hello Liverpool","intent":"travel","unused":{"reply":"nested reply should not matter"}}
```
JSON,
                        ],
                    ],
                ],
            ], 200),
        ]);

        $provider = new OpenAiCompatibleProvider();

        $payload = $provider->streamRecommendations(
            $this->providerConfig(),
            [['role' => 'user', 'content' => 'Plan a Liverpool day trip']]
        );

        $this->assertSame(
            [
                'intent' => 'travel',
                'reply' => 'Hello Liverpool',
                'recommendations' => [
                    [
                        'name' => 'Royal Albert Dock',
                        'query' => 'Royal Albert Dock, Liverpool, UK',
                        'reason' => 'Historic waterfront with museums.',
                    ],
                ],
                'citations' => [],
                'sources' => [],
            ],
            $payload
        );
    }

    public function test_stream_recommendations_rejects_payloads_that_do_not_match_required_schema(): void
    {
        Http::fake([
            '*' => Http::response([
                'choices' => [
                    [
                        'message' => [
                            'content' => '{"intent":"general","recommendations":[],"extra":"missing reply"}',
                        ],
                    ],
                ],
            ], 200),
        ]);

        $provider = new OpenAiCompatibleProvider();

        $this->expectException(ApiException::class);
        $this->expectExceptionMessage('AI provider output does not match required response schema');

        $provider->streamRecommendations(
            $this->providerConfig(),
            [['role' => 'user', 'content' => 'Say hello']]
        );
    }

    public function test_stream_recommendations_uses_responses_api_for_openai_web_search_and_collects_sources(): void
    {
        $requestBodies = [];
        $emitted = [];
        $statuses = [];

        Http::fake(function (Request $request) use (&$requestBodies) {
            $requestBodies[] = [
                'url' => $request->url(),
                'body' => $request->data(),
            ];

            return Http::response(implode("\n\n", [
                'event: response.output_item.added'."\n".'data: {"type":"response.output_item.added","output_index":0,"item":{"type":"web_search_call","status":"in_progress"}}',
                'event: response.output_text.delta'."\n".'data: {"type":"response.output_text.delta","delta":"{\\"reply\\":\\"Today brought "}',
                'event: response.output_text.delta'."\n".'data: {"type":"response.output_text.delta","delta":"market gains.\\",\\"intent\\":\\"general\\",\\"recommendations\\":[]}"}',
                'event: response.output_text.annotation.added'."\n".'data: {"type":"response.output_text.annotation.added","annotation":{"type":"url_citation","start_index":10,"end_index":15,"url":"https://example.com/news","title":"News Source"}}',
                'event: response.completed'."\n".'data: {"type":"response.completed","response":{"output":[{"type":"web_search_call","action":{"sources":[{"url":"https://example.com/news","title":"News Source"},{"url":"https://example.org/report","title":"Report"}]}},{"type":"message","content":[{"type":"output_text","text":"{\\"reply\\":\\"Today brought market gains.\\",\\"intent\\":\\"general\\",\\"recommendations\\":[]}","annotations":[{"type":"url_citation","start_index":10,"end_index":15,"url":"https://example.com/news","title":"News Source"}]}]}]}}',
            ]), 200, ['Content-Type' => 'text/event-stream']);
        });

        $provider = new OpenAiCompatibleProvider();

        $payload = $provider->streamRecommendations(
            $this->providerConfig(['id' => 'openai', 'model' => 'gpt-5.4']),
            [
                [
                    'role' => 'system',
                    'content' => 'Current date: 2026-04-04 (UTC). Interpret relative dates such as today, yesterday, tomorrow, this week, and recent against this date unless the user specifies another date.',
                ],
                ['role' => 'user', 'content' => 'Summarize UK news from the past 7 days'],
            ],
            true,
            function (string $delta) use (&$emitted): void {
                $emitted[] = $delta;
            },
            function (string $phase) use (&$statuses): void {
                $statuses[] = $phase;
            }
        );

        $this->assertSame('general', $payload['intent']);
        $this->assertSame('Today brought market gains.', $payload['reply']);
        $this->assertSame([], $payload['recommendations']);
        $this->assertCount(1, $payload['citations']);
        $this->assertSame('https://example.com/news', $payload['citations'][0]['url']);
        $this->assertTrue($payload['citations'][0]['endIndex'] > $payload['citations'][0]['startIndex']);
        $this->assertSame(
            [
                ['url' => 'https://example.com/news', 'title' => 'News Source'],
                ['url' => 'https://example.org/report', 'title' => 'Report'],
            ],
            $payload['sources']
        );
        $this->assertSame(
            [
                '{"reply":"Today brought ',
                'market gains.","intent":"general","recommendations":[]}',
            ],
            $emitted
        );
        $this->assertSame(['searching', 'answering'], $statuses);
        $this->assertCount(1, $requestBodies);
        $this->assertSame('https://example.test/v1/responses', $requestBodies[0]['url']);
        $this->assertSame('gpt-5.4', $requestBodies[0]['body']['model']);
        $this->assertTrue($requestBodies[0]['body']['stream']);
        $this->assertSame('required', $requestBodies[0]['body']['tool_choice']);
        $this->assertSame('web_search', $requestBodies[0]['body']['tools'][0]['type']);
        $this->assertTrue($requestBodies[0]['body']['tools'][0]['external_web_access']);
        $this->assertSame(['web_search_call.action.sources'], $requestBodies[0]['body']['include']);
        $this->assertSame('json_schema', $requestBodies[0]['body']['text']['format']['type']);
        $this->assertSame('system', $requestBodies[0]['body']['input'][0]['role']);
        $this->assertSame(
            'Current date: 2026-04-04 (UTC). Interpret relative dates such as today, yesterday, tomorrow, this week, and recent against this date unless the user specifies another date.',
            $requestBodies[0]['body']['input'][0]['content'][0]['text']
        );
    }

    public function test_stream_recommendations_retries_web_search_network_failures_before_succeeding(): void
    {
        $requestBodies = [];

        Http::fake(function (Request $request) use (&$requestBodies) {
            $requestBodies[] = [
                'url' => $request->url(),
                'body' => $request->data(),
            ];

            if (count($requestBodies) === 1) {
                return Http::failedConnection(
                    'cURL error 6: Could not resolve host: example.test'
                );
            }

            return Http::response(implode("\n\n", [
                'event: response.completed'."\n".'data: {"type":"response.completed","response":{"output":[{"type":"message","content":[{"type":"output_text","text":"{\\"intent\\":\\"general\\",\\"reply\\":\\"Recovered after retry.\\",\\"recommendations\\":[]}"}]}]}}',
            ]), 200, ['Content-Type' => 'text/event-stream']);
        });

        $provider = new OpenAiCompatibleProvider();

        $payload = $provider->streamRecommendations(
            $this->providerConfig(['id' => 'openai', 'model' => 'gpt-5.4']),
            [['role' => 'user', 'content' => 'Summarize UK news from the past 7 days']],
            true
        );

        $this->assertSame('Recovered after retry.', $payload['reply']);
        $this->assertCount(2, $requestBodies);
        $this->assertSame('https://example.test/v1/responses', $requestBodies[0]['url']);
        $this->assertSame('https://example.test/v1/responses', $requestBodies[1]['url']);
    }

    public function test_stream_recommendations_retries_chat_completion_network_failures_before_succeeding(): void
    {
        $requestBodies = [];

        Http::fake(function (Request $request) use (&$requestBodies) {
            $requestBodies[] = [
                'url' => $request->url(),
                'body' => $request->data(),
            ];

            if (count($requestBodies) === 1) {
                return Http::failedConnection(
                    'cURL error 6: Could not resolve host: example.test'
                );
            }

            return Http::response([
                'choices' => [
                    [
                        'message' => [
                            'content' => '{"intent":"travel","reply":"Retry succeeded.","recommendations":[]}',
                        ],
                    ],
                ],
            ], 200);
        });

        $provider = new OpenAiCompatibleProvider();

        $payload = $provider->streamRecommendations(
            $this->providerConfig(),
            [['role' => 'user', 'content' => 'Plan a Liverpool day trip']],
            false
        );

        $this->assertSame('Retry succeeded.', $payload['reply']);
        $this->assertSame([], $payload['citations']);
        $this->assertSame([], $payload['sources']);
        $this->assertCount(2, $requestBodies);
        $this->assertSame('https://example.test/v1/chat/completions', $requestBodies[0]['url']);
    }

    public function test_stream_recommendations_does_not_fallback_to_chat_completions_when_openai_responses_web_search_fails(): void
    {
        $requestBodies = [];

        Http::fake(function (Request $request) use (&$requestBodies) {
            $requestBodies[] = [
                'url' => $request->url(),
                'body' => $request->data(),
            ];

            return Http::response([
                'error' => [
                    'message' => 'Unknown parameter: tool_choice',
                ],
            ], 400);
        });

        $provider = new OpenAiCompatibleProvider();

        $this->expectException(\App\Support\ApiException::class);
        $this->expectExceptionMessage('Unknown parameter: tool_choice');

        try {
            $provider->streamRecommendations(
                $this->providerConfig(['id' => 'openai', 'model' => 'gpt-5.4']),
                [['role' => 'user', 'content' => 'What happened in UK news this week?']],
                true
            );
        } finally {
            $this->assertCount(1, $requestBodies);
            $this->assertSame('https://example.test/v1/responses', $requestBodies[0]['url']);
        }
    }

    public function test_stream_recommendations_reports_connection_timeouts_after_retry_exhaustion(): void
    {
        Log::spy();
        $requestBodies = [];
        Http::fake(function (Request $request) use (&$requestBodies) {
            $requestBodies[] = [
                'url' => $request->url(),
                'body' => $request->data(),
            ];

            return Http::failedConnection(
                'cURL error 28: Connection timed out after 15001 milliseconds'
            );
        });

        $provider = new OpenAiCompatibleProvider();

        $this->expectException(ApiException::class);
        $this->expectExceptionMessage('OpenAI API connection timed out');

        try {
            $provider->streamRecommendations(
                $this->providerConfig(['id' => 'openai', 'model' => 'gpt-5.4']),
                [['role' => 'user', 'content' => 'What happened in UK news this week?']],
                true
            );
        } finally {
            $this->assertCount(3, $requestBodies);
            Log::shouldHaveReceived('warning')
                ->times(3)
                ->withArgs(function (string $message, array $context): bool {
                    return $message === 'OpenAI request attempt failed'
                        && ($context['provider'] ?? null) === 'openai'
                        && ($context['model'] ?? null) === 'gpt-5.4'
                        && ($context['useWebSearch'] ?? null) === true
                        && ($context['attempt'] ?? null) >= 1
                        && ($context['exception_class'] ?? null) === \Illuminate\Http\Client\ConnectionException::class
                        && array_key_exists('http_status', $context);
                });
        }
    }

    public function test_stream_recommendations_reports_request_timeouts_after_retry_exhaustion(): void
    {
        Http::fake([
            '*' => Http::failedConnection(
                'cURL error 28: Operation timed out after 120001 milliseconds with 128 bytes received'
            ),
        ]);

        $provider = new OpenAiCompatibleProvider();

        $this->expectException(ApiException::class);
        $this->expectExceptionMessage('OpenAI API request timed out');

        $provider->streamRecommendations(
            $this->providerConfig(),
            [['role' => 'user', 'content' => 'Plan a Liverpool day trip']],
            false
        );
    }

    public function test_stream_recommendations_uses_output_text_for_assistant_history_in_responses_input(): void
    {
        $requestBodies = [];

        Http::fake(function (Request $request) use (&$requestBodies) {
            $requestBodies[] = [
                'url' => $request->url(),
                'body' => $request->data(),
            ];

            return Http::response(implode("\n\n", [
                'event: response.completed'."\n".'data: {"type":"response.completed","response":{"output":[{"type":"message","content":[{"type":"output_text","text":"{\\"intent\\":\\"general\\",\\"reply\\":\\"History accepted.\\",\\"recommendations\\":[]}"}]}]}}',
            ]), 200, ['Content-Type' => 'text/event-stream']);
        });

        $provider = new OpenAiCompatibleProvider();

        $payload = $provider->streamRecommendations(
            $this->providerConfig(['id' => 'openai', 'model' => 'gpt-5.4']),
            [
                ['role' => 'system', 'content' => 'You are helpful.'],
                ['role' => 'user', 'content' => 'What is the rate today?'],
                ['role' => 'assistant', 'content' => 'I can help with that.'],
                ['role' => 'user', 'content' => 'Check again.'],
            ],
            true
        );

        $this->assertSame('general', $payload['intent']);
        $this->assertSame('History accepted.', $payload['reply']);
        $this->assertCount(1, $requestBodies);
        $this->assertSame('https://example.test/v1/responses', $requestBodies[0]['url']);
        $this->assertSame('input_text', $requestBodies[0]['body']['input'][0]['content'][0]['type']);
        $this->assertSame('input_text', $requestBodies[0]['body']['input'][1]['content'][0]['type']);
        $this->assertSame('output_text', $requestBodies[0]['body']['input'][2]['content'][0]['type']);
        $this->assertSame('input_text', $requestBodies[0]['body']['input'][3]['content'][0]['type']);
    }

    public function test_stream_recommendations_with_assistant_history_does_not_trigger_input_text_validation_error(): void
    {
        Http::fake(function (Request $request) {
            $input = $request['input'] ?? [];

            foreach ($input as $item) {
                if (!is_array($item) || ($item['role'] ?? null) !== 'assistant') {
                    continue;
                }

                if (($item['content'][0]['type'] ?? null) === 'input_text') {
                    return Http::response([
                        'error' => [
                            'message' => "Invalid value: 'input_text'. Supported values are: 'output_text' and 'refusal'.",
                        ],
                    ], 400);
                }
            }

            return Http::response(implode("\n\n", [
                'event: response.completed'."\n".'data: {"type":"response.completed","response":{"output":[{"type":"message","content":[{"type":"output_text","text":"{\\"intent\\":\\"general\\",\\"reply\\":\\"Second request worked.\\",\\"recommendations\\":[]}"}]}]}}',
            ]), 200, ['Content-Type' => 'text/event-stream']);
        });

        $provider = new OpenAiCompatibleProvider();

        $payload = $provider->streamRecommendations(
            $this->providerConfig(['id' => 'openai', 'model' => 'gpt-5.4']),
            [
                ['role' => 'system', 'content' => 'You are helpful.'],
                ['role' => 'user', 'content' => 'Search today\'s GBP to CNY rate.'],
                ['role' => 'assistant', 'content' => 'Today it is around 9.31.'],
                ['role' => 'user', 'content' => 'Search it again.'],
            ],
            true
        );

        $this->assertSame(
            [
                'intent' => 'general',
                'reply' => 'Second request worked.',
                'recommendations' => [],
                'citations' => [],
                'sources' => [],
            ],
            $payload
        );
    }

    /**
     * @param  array<string, string>  $overrides
     * @return array<string, string>
     */
    private function providerConfig(array $overrides = []): array
    {
        return $overrides + [
            'apiKey' => 'test-key',
            'model' => 'gpt-4o-mini',
            'baseUri' => 'https://example.test/v1',
            'connectTimeoutSeconds' => 15,
            'timeoutSeconds' => 120,
            'retryAttempts' => 2,
            'retryBackoffMs' => 0,
        ];
    }
}
