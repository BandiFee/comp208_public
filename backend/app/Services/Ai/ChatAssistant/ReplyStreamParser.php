<?php

namespace App\Services\Ai\ChatAssistant;

class ReplyStreamParser
{
    private string $buffer = '';
    private int $position = 0;
    private string $state = 'search_key';
    private bool $replyComplete = false;

    public function push(string $chunk): string
    {
        if ($chunk === '') {
            return '';
        }

        $this->buffer .= $chunk;
        $delta = '';

        while ($this->position < strlen($this->buffer)) {
            if ($this->state === 'search_key') {
                $keyPosition = strpos($this->buffer, '"reply"', $this->position);
                if ($keyPosition === false) {
                    $this->position = max(0, strlen($this->buffer) - 6);

                    return $delta;
                }

                $this->position = $keyPosition + 7;
                $this->state = 'after_key';
                continue;
            }

            if ($this->state === 'after_key') {
                $next = $this->buffer[$this->position];
                if (preg_match('/\s/u', $next) === 1) {
                    $this->position++;
                    continue;
                }

                if ($next === ':') {
                    $this->position++;
                    continue;
                }

                if ($next === '"') {
                    $this->position++;
                    $this->state = 'in_string';
                    continue;
                }

                $this->position++;
                continue;
            }

            if ($this->state === 'in_string') {
                $nextChar = $this->buffer[$this->position];

                if ($nextChar === '"') {
                    $this->position++;
                    $this->replyComplete = true;
                    $this->state = 'done';
                    break;
                }

                if ($nextChar !== '\\') {
                    $delta .= $nextChar;
                    $this->position++;
                    continue;
                }

                $decoded = $this->decodeEscapeAtCurrentPosition();
                if ($decoded === null) {
                    return $delta;
                }

                $delta .= $decoded;
                continue;
            }

            $this->position = strlen($this->buffer);
            break;
        }

        return $delta;
    }

    public function isReplyComplete(): bool
    {
        return $this->replyComplete;
    }

    private function decodeEscapeAtCurrentPosition(): ?string
    {
        if ($this->position + 1 >= strlen($this->buffer)) {
            return null;
        }

        $escapeType = $this->buffer[$this->position + 1];
        $simpleEscapeMap = [
            '"' => '"',
            '\\' => '\\',
            '/' => '/',
            'b' => "\b",
            'f' => "\f",
            'n' => "\n",
            'r' => "\r",
            't' => "\t",
        ];

        if (array_key_exists($escapeType, $simpleEscapeMap)) {
            $this->position += 2;

            return $simpleEscapeMap[$escapeType];
        }

        if ($escapeType !== 'u') {
            $this->position += 2;

            return $escapeType;
        }

        if ($this->position + 6 > strlen($this->buffer)) {
            return null;
        }

        $unicodeEscape = substr($this->buffer, $this->position, 6);
        $hex = substr($unicodeEscape, 2, 4);
        if (!ctype_xdigit($hex)) {
            $this->position += 6;

            return '';
        }

        $codepoint = hexdec($hex);
        if ($this->isHighSurrogate($codepoint)) {
            if ($this->position + 12 > strlen($this->buffer)) {
                return null;
            }

            $nextEscape = substr($this->buffer, $this->position + 6, 6);
            if (str_starts_with($nextEscape, '\u') && ctype_xdigit(substr($nextEscape, 2, 4))) {
                $nextCodepoint = hexdec(substr($nextEscape, 2, 4));
                if ($this->isLowSurrogate($nextCodepoint)) {
                    $decoded = json_decode('"'.$unicodeEscape.$nextEscape.'"');
                    $this->position += 12;

                    return is_string($decoded) ? $decoded : '';
                }
            }
        }

        $decoded = json_decode('"'.$unicodeEscape.'"');
        $this->position += 6;

        return is_string($decoded) ? $decoded : '';
    }

    private function isHighSurrogate(int $codepoint): bool
    {
        return $codepoint >= 0xD800 && $codepoint <= 0xDBFF;
    }

    private function isLowSurrogate(int $codepoint): bool
    {
        return $codepoint >= 0xDC00 && $codepoint <= 0xDFFF;
    }
}
