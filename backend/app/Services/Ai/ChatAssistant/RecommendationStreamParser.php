<?php

namespace App\Services\Ai\ChatAssistant;

class RecommendationStreamParser
{
    private string $buffer = '';

    private int $position = 0;

    private string $state = 'search_key';

    private ?int $objectStart = null;

    private int $braceDepth = 0;

    private bool $insideString = false;

    private bool $escaping = false;

    /**
     * @return array<int, array<string, mixed>>
     */
    public function push(string $chunk): array
    {
        if ($chunk === '') {
            return [];
        }

        $this->buffer .= $chunk;
        $emitted = [];

        while ($this->position < strlen($this->buffer)) {
            if ($this->state === 'search_key') {
                $keyPosition = strpos($this->buffer, '"recommendations"', $this->position);
                if ($keyPosition === false) {
                    $this->position = max(0, strlen($this->buffer) - 18);

                    return $emitted;
                }

                $this->position = $keyPosition + strlen('"recommendations"');
                $this->state = 'after_key';
                continue;
            }

            if ($this->state === 'after_key') {
                $next = $this->buffer[$this->position];
                if (preg_match('/\s/u', $next) === 1 || $next === ':') {
                    $this->position++;
                    continue;
                }

                if ($next === '[') {
                    $this->position++;
                    $this->state = 'in_array';
                    continue;
                }

                $this->position++;
                continue;
            }

            if ($this->state === 'in_array') {
                $next = $this->buffer[$this->position];
                if (preg_match('/\s/u', $next) === 1 || $next === ',') {
                    $this->position++;
                    continue;
                }

                if ($next === ']') {
                    $this->position++;
                    $this->state = 'done';
                    break;
                }

                if ($next === '{') {
                    $this->objectStart = $this->position;
                    $this->braceDepth = 1;
                    $this->insideString = false;
                    $this->escaping = false;
                    $this->position++;
                    $this->state = 'in_object';
                    continue;
                }

                $this->position++;
                continue;
            }

            if ($this->state === 'in_object') {
                while ($this->position < strlen($this->buffer)) {
                    $next = $this->buffer[$this->position];

                    if ($this->escaping) {
                        $this->escaping = false;
                        $this->position++;
                        continue;
                    }

                    if ($this->insideString) {
                        if ($next === '\\') {
                            $this->escaping = true;
                        } elseif ($next === '"') {
                            $this->insideString = false;
                        }

                        $this->position++;
                        continue;
                    }

                    if ($next === '"') {
                        $this->insideString = true;
                        $this->position++;
                        continue;
                    }

                    if ($next === '{') {
                        $this->braceDepth++;
                        $this->position++;
                        continue;
                    }

                    if ($next === '}') {
                        $this->braceDepth--;
                        $this->position++;

                        if ($this->braceDepth === 0 && $this->objectStart !== null) {
                            $candidate = substr(
                                $this->buffer,
                                $this->objectStart,
                                $this->position - $this->objectStart
                            );
                            $decoded = json_decode($candidate, true);
                            if (is_array($decoded)) {
                                $emitted[] = $decoded;
                            }

                            $this->objectStart = null;
                            $this->state = 'in_array';
                            break;
                        }

                        continue;
                    }

                    $this->position++;
                }

                if ($this->state === 'in_object') {
                    return $emitted;
                }

                continue;
            }

            $this->position = strlen($this->buffer);
            break;
        }

        return $emitted;
    }
}
