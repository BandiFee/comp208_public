<?php

namespace Tests\Unit\Ai;

use App\Services\Ai\ChatAssistant\ChatAssistantPayloadNormalizer;
use PHPUnit\Framework\TestCase;

class ChatAssistantPayloadNormalizerTest extends TestCase
{
    public function test_travel_reply_is_preserved_without_appending_recommendation_names(): void
    {
        $normalizer = new ChatAssistantPayloadNormalizer();

        $normalized = $normalizer->normalize([
            'intent' => 'travel',
            'reply' => 'Here is a compact Shanghai route for one day.',
            'recommendations' => [
                [
                    'name' => 'The Bund',
                    'query' => 'The Bund, Shanghai, China',
                    'reason' => 'Historic waterfront promenade with skyline views.',
                ],
                [
                    'name' => 'Yu Garden',
                    'query' => 'Yu Garden, Shanghai, China',
                    'reason' => 'Classic garden stop in the old city.',
                ],
            ],
        ]);

        $this->assertSame('travel', $normalized['intent']);
        $this->assertSame('Here is a compact Shanghai route for one day.', $normalized['reply']);
        $this->assertCount(2, $normalized['recommendations']);
    }

    public function test_general_reply_without_reminder_is_preserved_without_appending_english_text(): void
    {
        $normalizer = new ChatAssistantPayloadNormalizer();

        $normalized = $normalizer->normalize([
            'intent' => 'general',
            'reply' => 'Liverpool is known for its maritime history and music scene.',
            'recommendations' => [],
        ]);

        $this->assertSame(
            'Liverpool is known for its maritime history and music scene.',
            $normalized['reply']
        );
    }

    public function test_general_reply_in_english_is_preserved_without_appending_english_text(): void
    {
        $normalizer = new ChatAssistantPayloadNormalizer();

        $normalized = $normalizer->normalize([
            'intent' => 'general',
            'reply' => 'Absolutely. I can also recommend a travel itinerary based on your destination and preferences.',
            'recommendations' => [],
        ]);

        $this->assertSame(
            'Absolutely. I can also recommend a travel itinerary based on your destination and preferences.',
            $normalized['reply']
        );
    }

    public function test_general_reply_in_spanish_is_preserved_without_appending_english_text(): void
    {
        $normalizer = new ChatAssistantPayloadNormalizer();

        $normalized = $normalizer->normalize([
            'intent' => 'general',
            'reply' => 'Claro. Tambien puedo recomendarte un itinerario de viaje segun tu destino y preferencias.',
            'recommendations' => [],
        ]);

        $this->assertSame(
            'Claro. Tambien puedo recomendarte un itinerario de viaje segun tu destino y preferencias.',
            $normalized['reply']
        );
    }

    public function test_general_reply_in_english_with_itinerary_reference_stays_unchanged(): void
    {
        $normalizer = new ChatAssistantPayloadNormalizer();

        $normalized = $normalizer->normalize([
            'intent' => 'general',
            'reply' => 'Absolutely. I can also recommend a travel itinerary based on your destination and preferences.',
            'recommendations' => [],
        ]);

        $this->assertSame(
            'Absolutely. I can also recommend a travel itinerary based on your destination and preferences.',
            $normalized['reply']
        );
    }

    public function test_travel_recommendations_are_deduped_while_reply_stays_unchanged(): void
    {
        $normalizer = new ChatAssistantPayloadNormalizer();

        $normalized = $normalizer->normalize([
            'intent' => 'travel',
            'reply' => 'Focus on the Bund area for a short evening plan.',
            'recommendations' => [
                [
                    'name' => 'The Bund',
                    'query' => 'The Bund, Shanghai, China',
                    'reason' => 'Historic waterfront promenade with skyline views.',
                ],
                [
                    'name' => 'Bund Waterfront',
                    'query' => 'The Bund, Shanghai, China',
                    'reason' => 'Duplicate query should be removed.',
                ],
            ],
        ]);

        $this->assertSame('Focus on the Bund area for a short evening plan.', $normalized['reply']);
        $this->assertCount(1, $normalized['recommendations']);
    }

    public function test_empty_general_reply_stays_empty_without_english_fallback_text(): void
    {
        $normalizer = new ChatAssistantPayloadNormalizer();

        $normalized = $normalizer->normalize([
            'intent' => 'general',
            'reply' => '',
            'recommendations' => [],
        ]);

        $this->assertSame('', $normalized['reply']);
    }

    public function test_empty_travel_reply_stays_empty_without_english_fallback(): void
    {
        $normalizer = new ChatAssistantPayloadNormalizer();

        $normalized = $normalizer->normalize([
            'intent' => 'travel',
            'reply' => '',
            'recommendations' => [],
        ]);

        $this->assertSame('', $normalized['reply']);
    }
}
