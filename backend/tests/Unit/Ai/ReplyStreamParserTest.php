<?php

namespace Tests\Unit\Ai;

use App\Services\Ai\ChatAssistant\ReplyStreamParser;
use Tests\TestCase;

class ReplyStreamParserTest extends TestCase
{
    public function test_parser_emits_reply_text_before_later_fields_finish_streaming(): void
    {
        $parser = new ReplyStreamParser();
        $chunks = [
            '{"reply":"Hello',
            ' Liverpool',
            '!\nNext stop","intent":"travel","recommendations":[]}',
        ];

        $decoded = '';
        $decoded .= $parser->push($chunks[0]);
        $this->assertSame('Hello', $decoded);
        $this->assertFalse($parser->isReplyComplete());

        $decoded .= $parser->push($chunks[1]);
        $decoded .= $parser->push($chunks[2]);

        $this->assertSame("Hello Liverpool!\nNext stop", $decoded);
        $this->assertTrue($parser->isReplyComplete());
    }

    public function test_parser_decodes_escaped_quotes_and_unicode_surrogate_pairs(): void
    {
        $parser = new ReplyStreamParser();
        $chunks = [
            '{"reply":"He said: \\"hi\\"',
            ' \\uD83D\\uDE80',
            ' and \\u0068\\u0065\\u006C\\u006C\\u006F","intent":"general","recommendations":[]}',
        ];

        $decoded = '';
        foreach ($chunks as $chunk) {
            $decoded .= $parser->push($chunk);
        }

        $this->assertSame('He said: "hi" 🚀 and hello', $decoded);
        $this->assertTrue($parser->isReplyComplete());
    }
}
