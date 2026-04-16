<?php

namespace Tests\Unit\Ai;

use PHPUnit\Framework\TestCase;

class AiConfigTest extends TestCase
{
    public function test_ai_config_resolves_provider_api_keys_within_the_config_file(): void
    {
        $originalOpenAi = getenv('OPENAI_API_KEY');
        $originalGithub = getenv('GITHUB_API_KEY');
        $originalOpenAiConnectTimeout = getenv('OPENAI_CONNECT_TIMEOUT_SECONDS');
        $originalOpenAiTimeout = getenv('OPENAI_TIMEOUT_SECONDS');
        $originalOpenAiRetryAttempts = getenv('OPENAI_RETRY_ATTEMPTS');
        $originalOpenAiRetryBackoffMs = getenv('OPENAI_RETRY_BACKOFF_MS');

        putenv('OPENAI_API_KEY=test-openai-key');
        putenv('GITHUB_API_KEY=test-github-key');
        putenv('OPENAI_CONNECT_TIMEOUT_SECONDS=17');
        putenv('OPENAI_TIMEOUT_SECONDS=135');
        putenv('OPENAI_RETRY_ATTEMPTS=4');
        putenv('OPENAI_RETRY_BACKOFF_MS=750');

        try {
            /** @var array<string, mixed> $config */
            $config = require dirname(__DIR__, 3).'/config/ai.php';
        } finally {
            putenv('OPENAI_API_KEY'.($originalOpenAi === false ? '' : '='.$originalOpenAi));
            putenv('GITHUB_API_KEY'.($originalGithub === false ? '' : '='.$originalGithub));
            putenv(
                'OPENAI_CONNECT_TIMEOUT_SECONDS'
                .($originalOpenAiConnectTimeout === false ? '' : '='.$originalOpenAiConnectTimeout)
            );
            putenv('OPENAI_TIMEOUT_SECONDS'.($originalOpenAiTimeout === false ? '' : '='.$originalOpenAiTimeout));
            putenv(
                'OPENAI_RETRY_ATTEMPTS'
                .($originalOpenAiRetryAttempts === false ? '' : '='.$originalOpenAiRetryAttempts)
            );
            putenv(
                'OPENAI_RETRY_BACKOFF_MS'
                .($originalOpenAiRetryBackoffMs === false ? '' : '='.$originalOpenAiRetryBackoffMs)
            );
        }

        $providers = $config['providers'] ?? [];

        $this->assertSame('test-github-key', $providers[0]['apiKey'] ?? null);
        $this->assertSame('test-openai-key', $providers[1]['apiKey'] ?? null);
        $this->assertSame(17.0, $providers[1]['connectTimeoutSeconds'] ?? null);
        $this->assertSame(135.0, $providers[1]['timeoutSeconds'] ?? null);
        $this->assertSame(4, $providers[1]['retryAttempts'] ?? null);
        $this->assertSame(750, $providers[1]['retryBackoffMs'] ?? null);
        $this->assertArrayNotHasKey('apiKeyEnv', $providers[0] ?? []);
        $this->assertArrayNotHasKey('apiKeyEnv', $providers[1] ?? []);
    }
}
