<?php

namespace App\Services\Ai\ChatAssistant;

class ChatAssistantPayloadNormalizer
{
    public function __construct(
        private readonly int $maxRecommendations = 20
    ) {}

    /**
     * @param  array<string, mixed>  $payload
     * @return array{intent: string, reply: string, recommendations: array<int, array{name: string, query: string, reason: string}>}
     */
    public function normalize(array $payload): array
    {
        $normalizedRecommendations = $this->normalizeRecommendations($payload['recommendations'] ?? []);
        $intent = $this->normalizeIntent($payload['intent'] ?? null, $normalizedRecommendations);
        $reply = $this->normalizeReply((string) ($payload['reply'] ?? ''), $intent);

        if ($intent === 'general') {
            $normalizedRecommendations = [];
        }

        return [
            'intent' => $intent,
            'reply' => $reply,
            'recommendations' => $normalizedRecommendations,
        ];
    }

    /**
     * @param  mixed  $item
     * @return array{name: string, query: string, reason: string}|null
     */
    public function normalizeRecommendationItem(mixed $item): ?array
    {
        if (!is_array($item)) {
            return null;
        }

        $name = trim((string) ($item['name'] ?? ''));
        $query = trim((string) ($item['query'] ?? $name));
        $reason = trim((string) ($item['reason'] ?? ''));
        if ($query === '') {
            return null;
        }

        return [
            'name' => $name !== '' ? mb_substr($name, 0, 120) : mb_substr($query, 0, 120),
            'query' => mb_substr($query, 0, 180),
            'reason' => mb_substr($reason, 0, 200),
        ];
    }

    /**
     * @param  mixed  $intent
     * @param  array<int, array{name: string, query: string, reason: string}>  $recommendations
     */
    private function normalizeIntent(mixed $intent, array $recommendations): string
    {
        $normalizedIntent = strtolower(trim((string) $intent));
        if (in_array($normalizedIntent, ['travel', 'general'], true)) {
            return $normalizedIntent;
        }

        return $recommendations !== [] ? 'travel' : 'general';
    }

    private function normalizeReply(string $reply, string $intent): string
    {
        return trim($reply);
    }

    /**
     * @param  mixed  $recommendations
     * @return array<int, array{name: string, query: string, reason: string}>
     */
    private function normalizeRecommendations(mixed $recommendations): array
    {
        if (!is_array($recommendations)) {
            return [];
        }

        $normalized = [];
        $seen = [];
        foreach ($recommendations as $item) {
            $normalizedItem = $this->normalizeRecommendationItem($item);
            if ($normalizedItem === null) {
                continue;
            }

            $dedupeKey = strtolower($normalizedItem['query']);
            if (isset($seen[$dedupeKey])) {
                continue;
            }
            $seen[$dedupeKey] = true;

            $normalized[] = $normalizedItem;

            if (count($normalized) >= $this->maxRecommendations) {
                break;
            }
        }

        return $normalized;
    }
}
