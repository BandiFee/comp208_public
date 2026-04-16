<?php

namespace Tests\Unit\Ai;

use App\Services\Ai\ProviderRegistry;
use Tests\TestCase;

class ProviderRegistryTest extends TestCase
{
    public function test_resolve_provider_preserves_openai_transport_settings(): void
    {
        config()->set('ai.providers', [
            [
                'id' => 'openai',
                'name' => 'OpenAI',
                'type' => 'openai_compatible',
                'apiKey' => 'test-key',
                'model' => 'gpt-5.4',
                'models' => [
                    ['id' => 'gpt-5.4', 'webSearch' => true],
                ],
                'default' => true,
                'enabled' => true,
                'connectTimeoutSeconds' => 17,
                'timeoutSeconds' => 135,
                'retryAttempts' => 4,
                'retryBackoffMs' => 750,
            ],
        ]);

        $registry = new ProviderRegistry();
        $provider = $registry->resolveProvider('openai');

        $this->assertSame(17.0, $provider['connectTimeoutSeconds']);
        $this->assertSame(135.0, $provider['timeoutSeconds']);
        $this->assertSame(4, $provider['retryAttempts']);
        $this->assertSame(750, $provider['retryBackoffMs']);
    }
}
