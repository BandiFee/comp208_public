<?php

namespace App\Services\Ai;

class AiProvidersService
{
    public function __construct(
        private readonly ProviderRegistry $providerRegistry
    ) {}

    /**
     * @return array<string, mixed>
     */
    public function execute(): array
    {
        $providers = $this->providerRegistry->getFrontendProviders();

        $defaultProvider = null;
        $defaultModel = null;
        foreach ($providers as $provider) {
            if (!empty($provider['default'])) {
                $defaultProvider = $provider['id'];
                $defaultModel = (string) ($provider['defaultModel'] ?? '');
                break;
            }
        }

        if ($defaultProvider === null && !empty($providers)) {
            $defaultProvider = $providers[0]['id'];
            $defaultModel = (string) ($providers[0]['defaultModel'] ?? '');
        }

        return [
            'defaultProvider' => $defaultProvider,
            'defaultModel' => $defaultModel,
            'providers' => $providers,
        ];
    }
}
