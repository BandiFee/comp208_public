<?php

namespace Tests\Unit\Ai;

use App\Services\Ai\ChatAssistant\RecommendationStreamParser;
use Tests\TestCase;

class RecommendationStreamParserTest extends TestCase
{
    public function test_parser_emits_recommendation_items_across_chunk_boundaries(): void
    {
        $parser = new RecommendationStreamParser();
        $chunks = [
            '{"intent":"travel","reply":"Hello Liverpool","recommendations":[{"name":"Royal',
            ' Albert Dock","query":"Royal Albert Dock, Liverpool, UK","reason":"Historic waterfront',
            ' with walkable museums."},{"name":"Walker Art Gallery","query":"Walker Art Gallery, Liverpool, UK","reason":"Central museum stop',
            ' with European art highlights."}]}',
        ];

        $emitted = [];
        foreach ($chunks as $chunk) {
            $emitted = [...$emitted, ...$parser->push($chunk)];
        }

        $this->assertCount(2, $emitted);
        $this->assertSame('Royal Albert Dock', $emitted[0]['name']);
        $this->assertSame('Walker Art Gallery', $emitted[1]['name']);
    }
}
