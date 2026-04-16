<?php

namespace App\Services\Ai\ChatAssistant;

use App\Services\Ai\OpenAiCompatibleProvider;
use App\Services\Ai\ProviderRegistry;
use App\Support\ApiException;

class ChatAssistantService
{
    private const MAX_RECOMMENDATIONS = 20;

    public function __construct(
        private readonly ProviderRegistry $providerRegistry,
        private readonly OpenAiCompatibleProvider $openAiCompatibleProvider,
        private readonly ChatAssistantPromptBuilder $promptBuilder,
        private readonly ChatAssistantPayloadNormalizer $payloadNormalizer
    ) {}

    /**
     * @param  array<string, mixed>  $payload
     * @return array{message: string, history: array<int, array{role: string, text: string}>, useWebSearch: bool, providerConfig: array<string, mixed>, providerType: string, messages: array<int, array<string, mixed>>}
     */
    public function prepareStreamExecution(array $payload): array
    {
        return $this->buildExecutionContext($payload);
    }

    /**
     * @param  array{message: string, history: array<int, array{role: string, text: string}>, useWebSearch: bool, providerConfig: array<string, mixed>, providerType: string, messages: array<int, array<string, mixed>>}  $executionContext
     */
    public function streamPreparedExecution(array $executionContext, callable $emit): void
    {
        $providerConfig = $executionContext['providerConfig'];
        $providerType = $executionContext['providerType'];
        $useWebSearch = $executionContext['useWebSearch'];
        $messages = $executionContext['messages'];

        $emit('meta', [
            'provider' => (string) ($providerConfig['id'] ?? ''),
            'model' => (string) ($providerConfig['model'] ?? ''),
        ]);

        $replyParser = new ReplyStreamParser();
        $recommendationParser = new RecommendationStreamParser();
        $emittedRecommendationCount = 0;
        $seenRecommendationQueries = [];
        $latestStreamPhase = null;
        $emitStreamPhase = static function (string $phase) use ($emit, &$latestStreamPhase): void {
            if (!in_array($phase, ['searching', 'answering'], true) || $phase === $latestStreamPhase) {
                return;
            }

            $latestStreamPhase = $phase;
            $emit('status', ['phase' => $phase]);
        };
        $responsePayload = $this->requestStreamedResponsePayload(
            $providerType,
            $providerConfig,
            $messages,
            $useWebSearch,
            function (string $contentDelta) use (
                $replyParser,
                $recommendationParser,
                $emit,
                &$emittedRecommendationCount,
                &$seenRecommendationQueries
            ): void {
                $replyDelta = $replyParser->push($contentDelta);
                if ($replyDelta !== '') {
                    $emit('reply-delta', ['text' => $replyDelta]);
                }

                foreach ($recommendationParser->push($contentDelta) as $recommendation) {
                    if ($emittedRecommendationCount >= self::MAX_RECOMMENDATIONS) {
                        break;
                    }

                    $normalizedRecommendation = $this->payloadNormalizer->normalizeRecommendationItem($recommendation);
                    if ($normalizedRecommendation === null) {
                        continue;
                    }

                    $dedupeKey = strtolower($normalizedRecommendation['query']);
                    if (isset($seenRecommendationQueries[$dedupeKey])) {
                        continue;
                    }

                    $seenRecommendationQueries[$dedupeKey] = true;

                    $emit('recommendation-item', [
                        'index' => $emittedRecommendationCount,
                        'recommendation' => $normalizedRecommendation,
                    ]);
                    $emittedRecommendationCount++;
                }
            },
            $emitStreamPhase
        );

        $normalizedCitations = $this->normalizeCitations($responsePayload['citations'] ?? []);
        $normalizedSources = $this->normalizeSources($responsePayload['sources'] ?? []);
        $normalized = $this->payloadNormalizer->normalize($responsePayload);
        if ($normalized['reply'] === '') {
            throw new ApiException('AI provider response missing message content', 502);
        }

        $emit('complete', [
            'provider' => (string) ($providerConfig['id'] ?? ''),
            'model' => (string) ($providerConfig['model'] ?? ''),
            'intent' => $normalized['intent'],
            'reply' => $normalized['reply'],
            'recommendations' => $normalized['recommendations'],
            'citations' => $normalizedCitations,
            'sources' => $normalizedSources,
        ]);
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array{message: string, history: array<int, array{role: string, text: string}>, useWebSearch: bool, providerConfig: array<string, mixed>, providerType: string, messages: array<int, array<string, mixed>>}
     */
    private function buildExecutionContext(array $payload): array
    {
        $message = trim((string) ($payload['message'] ?? ''));
        if ($message === '') {
            throw new ApiException('Missing required field: message', 400);
        }

        $requestedProvider = trim((string) ($payload['provider'] ?? ''));
        $requestedModel = trim((string) ($payload['model'] ?? ''));
        $useWebSearch = $this->resolveWebSearch($payload);

        $providerConfig = $this->providerRegistry->resolveProvider(
            $requestedProvider !== '' ? $requestedProvider : null,
            $requestedModel !== '' ? $requestedModel : null
        );

        $this->assertWebSearchSupported($providerConfig, $useWebSearch);

        $providerType = (string) ($providerConfig['type'] ?? '');
        $history = $this->normalizeHistory($payload['history'] ?? []);
        $currentDateContext = $useWebSearch ? $this->buildCurrentDateContext() : null;
        $messages = $this->promptBuilder->buildMessages(
            $message,
            $history,
            $useWebSearch,
            self::MAX_RECOMMENDATIONS,
            $currentDateContext
        );

        return [
            'message' => $message,
            'history' => $history,
            'useWebSearch' => $useWebSearch,
            'providerConfig' => $providerConfig,
            'providerType' => $providerType,
            'messages' => $messages,
        ];
    }

    private function buildCurrentDateContext(): string
    {
        $timezone = trim((string) config('app.timezone', 'UTC'));
        if ($timezone === '') {
            $timezone = 'UTC';
        }

        return sprintf('%s (%s)', now($timezone)->format('Y-m-d'), $timezone);
    }

    /**
     * @param  array<string, mixed>  $providerConfig
     */
    private function assertWebSearchSupported(array $providerConfig, bool $useWebSearch): void
    {
        if (
            !$useWebSearch ||
            $this->providerRegistry->isModelWebSearchSupported($providerConfig, (string) ($providerConfig['model'] ?? ''))
        ) {
            return;
        }

        $providerId = trim((string) ($providerConfig['id'] ?? ''));
        $modelId = trim((string) ($providerConfig['model'] ?? ''));
        throw new ApiException(
            sprintf(
                'webSearch is not supported for model "%s" on provider "%s".',
                $modelId !== '' ? $modelId : 'unknown',
                $providerId !== '' ? $providerId : 'unknown'
            ),
            400
        );
    }

    /**
     * @param  array<string, mixed>  $providerConfig
     * @param  array<int, array<string, mixed>>  $messages
     * @return array<string, mixed>
     */
    private function requestStreamedResponsePayload(
        string $providerType,
        array $providerConfig,
        array $messages,
        bool $useWebSearch,
        callable $onContentDelta,
        ?callable $onStatus = null
    ): array {
        $responsePayload = match ($providerType) {
            'openai_compatible', 'openai' => $this->openAiCompatibleProvider->streamRecommendations(
                $providerConfig,
                $messages,
                $useWebSearch,
                $onContentDelta,
                $onStatus
            ),
            default => throw new ApiException('Unsupported AI provider type: '.$providerType, 500),
        };

        if (!is_array($responsePayload)) {
            throw new ApiException('AI output is not valid JSON', 502);
        }

        return $responsePayload;
    }

    /**
     * @param  mixed  $history
     * @return array<int, array{role: string, text: string}>
     */
    private function normalizeHistory(mixed $history): array
    {
        if (!is_array($history)) {
            return [];
        }

        $normalized = [];
        foreach ($history as $item) {
            if (!is_array($item)) {
                continue;
            }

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

        return $normalized;
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function resolveWebSearch(array $payload): bool
    {
        if (!array_key_exists('webSearch', $payload)) {
            return false;
        }

        $raw = $payload['webSearch'];
        if (is_bool($raw)) {
            return $raw;
        }

        $parsed = filter_var($raw, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
        if ($parsed === null) {
            throw new ApiException('Invalid webSearch value, expected boolean', 400);
        }

        return $parsed;
    }

    /**
     * @param  mixed  $citations
     * @return array<int, array{startIndex: int, endIndex: int, url: string, title: string}>
     */
    private function normalizeCitations(mixed $citations): array
    {
        if (!is_array($citations)) {
            return [];
        }

        $normalized = [];
        $seen = [];

        foreach ($citations as $citation) {
            if (!is_array($citation)) {
                continue;
            }

            $url = trim((string) ($citation['url'] ?? ''));
            $title = trim((string) ($citation['title'] ?? ''));
            $startIndex = (int) ($citation['startIndex'] ?? -1);
            $endIndex = (int) ($citation['endIndex'] ?? -1);
            if ($url === '' || $startIndex < 0 || $endIndex <= $startIndex) {
                continue;
            }

            $key = implode('|', [$url, $title, $startIndex, $endIndex]);
            if (isset($seen[$key])) {
                continue;
            }
            $seen[$key] = true;

            $normalized[] = [
                'startIndex' => $startIndex,
                'endIndex' => $endIndex,
                'url' => $url,
                'title' => $title,
            ];
        }

        usort($normalized, static function (array $left, array $right): int {
            return [$left['startIndex'], $left['endIndex']] <=> [$right['startIndex'], $right['endIndex']];
        });

        return $normalized;
    }

    /**
     * @param  mixed  $sources
     * @return array<int, array{url: string, title: string}>
     */
    private function normalizeSources(mixed $sources): array
    {
        if (!is_array($sources)) {
            return [];
        }

        $normalized = [];
        $seen = [];

        foreach ($sources as $source) {
            if (!is_array($source)) {
                continue;
            }

            $url = trim((string) ($source['url'] ?? ''));
            if ($url === '' || isset($seen[$url])) {
                continue;
            }
            $seen[$url] = true;

            $normalized[] = [
                'url' => $url,
                'title' => trim((string) ($source['title'] ?? '')),
            ];
        }

        return $normalized;
    }
}
