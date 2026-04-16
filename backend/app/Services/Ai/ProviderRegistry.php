<?php

namespace App\Services\Ai;

use App\Support\ApiException;

class ProviderRegistry
{
    /**
     * @return array<string, mixed>
     */
    public function resolveProvider(?string $requestedId = null, ?string $requestedModel = null): array
    {
        $providersById = $this->getProvidersById();
        $providerId = $this->resolveProviderId($requestedId);

        if (!isset($providersById[$providerId])) {
            throw new ApiException('Unknown AI provider: '.$providerId, 400);
        }

        $provider = $providersById[$providerId];
        if (!$provider['enabled']) {
            throw new ApiException('AI provider is disabled: '.$providerId, 400);
        }

        if (trim((string) $provider['apiKey']) === '') {
            throw new ApiException('AI provider is not configured: '.$providerId, 500);
        }

        $provider['model'] = $this->resolveModel($provider, $requestedModel);

        return $provider;
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    public function getFrontendProviders(): array
    {
        $providers = $this->getProviders();
        $frontendProviders = [];

        foreach ($providers as $provider) {
            if (!$provider['enabled'] || trim((string) $provider['apiKey']) === '') {
                continue;
            }

            $frontendProviders[] = [
                'id' => $provider['id'],
                'name' => $provider['name'],
                'type' => $provider['type'],
                'model' => $provider['defaultModel'],
                'defaultModel' => $provider['defaultModel'],
                'models' => $provider['models'],
                'modelOptions' => $provider['modelOptions'],
                'default' => (bool) $provider['default'],
            ];
        }

        if (!empty($frontendProviders)) {
            $hasDefault = false;
            foreach ($frontendProviders as $provider) {
                if ($provider['default']) {
                    $hasDefault = true;
                    break;
                }
            }
            if (!$hasDefault) {
                $frontendProviders[0]['default'] = true;
            }
        }

        return $frontendProviders;
    }

    /**
     * @param  array<string, mixed>  $provider
     */
    public function isModelWebSearchSupported(array $provider, string $model): bool
    {
        $modelId = trim($model);
        if ($modelId === '') {
            return false;
        }

        $supportByModel = $provider['webSearchSupportByModel'] ?? null;
        if (is_array($supportByModel) && array_key_exists($modelId, $supportByModel)) {
            return (bool) $supportByModel[$modelId];
        }

        $modelOptions = $provider['modelOptions'] ?? [];
        if (!is_array($modelOptions)) {
            return false;
        }

        foreach ($modelOptions as $option) {
            if (!is_array($option)) {
                continue;
            }

            if ($modelId !== trim((string) ($option['id'] ?? ''))) {
                continue;
            }

            return (bool) ($option['webSearchSupported'] ?? false);
        }

        return false;
    }

    public function resolveProviderId(?string $requestedId = null): string
    {
        $candidate = strtolower(trim((string) $requestedId));
        if ($candidate !== '') {
            return $candidate;
        }

        $providers = $this->getProviders();
        $defaultProvider = $this->findDefaultProvider($providers);
        if ($defaultProvider !== null) {
            return $defaultProvider['id'];
        }

        foreach ($providers as $provider) {
            if ($provider['enabled'] && trim((string) $provider['apiKey']) !== '') {
                return $provider['id'];
            }
        }

        throw new ApiException('No enabled AI providers configured', 500);
    }

    /**
     * @return array<string, array<string, mixed>>
     */
    private function getProvidersById(): array
    {
        $indexed = [];
        foreach ($this->getProviders() as $provider) {
            $indexed[$provider['id']] = $provider;
        }

        return $indexed;
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function getProviders(): array
    {
        return $this->loadProvidersFromConfig();
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function loadProvidersFromConfig(): array
    {
        $configured = config('ai.providers', []);
        if (!is_array($configured)) {
            throw new ApiException('Invalid AI providers configuration', 500);
        }

        $providers = $this->normalizeProviders($configured);
        if (!empty($providers)) {
            return $providers;
        }

        throw new ApiException('AI providers are not configured', 500);
    }

    /**
     * @param  array<int, mixed>  $decoded
     * @return array<int, array<string, mixed>>
     */
    private function normalizeProviders(array $decoded): array
    {
        $providers = [];
        foreach ($decoded as $item) {
            if (!is_array($item)) {
                continue;
            }

            $id = strtolower(trim((string) ($item['id'] ?? '')));
            if ($id === '') {
                continue;
            }

            $type = $this->normalizeType((string) ($item['type'] ?? 'openai_compatible'));
            $name = trim((string) ($item['name'] ?? $this->defaultName($id)));
            if ($name === '') {
                $name = $this->defaultName($id);
            }

            $apiKey = trim((string) ($item['apiKey'] ?? ''));

            $model = trim((string) ($item['model'] ?? ''));
            $modelOptions = $this->normalizeModelOptions($item['models'] ?? null);
            if ($model !== '' && !$this->hasModelOption($modelOptions, $model)) {
                array_unshift($modelOptions, [
                    'id' => $model,
                    'webSearchSupported' => false,
                ]);
            }

            if (empty($modelOptions)) {
                $modelOptions = [[
                    'id' => 'gpt-4o-mini',
                    'webSearchSupported' => false,
                ]];
            }

            $modelOptions = $this->dedupeModelOptions($modelOptions);
            $models = array_values(array_map(
                static fn (array $option): string => (string) $option['id'],
                $modelOptions
            ));

            $defaultModel = trim((string) ($item['defaultModel'] ?? $model));
            if ($defaultModel === '') {
                $defaultModel = $models[0];
            }
            if (!in_array($defaultModel, $models, true)) {
                $models[] = $defaultModel;
                $modelOptions[] = [
                    'id' => $defaultModel,
                    'webSearchSupported' => false,
                ];
            }
            $modelOptions = $this->dedupeModelOptions($modelOptions);

            $webSearchSupportByModel = [];
            foreach ($modelOptions as $option) {
                $optionId = (string) ($option['id'] ?? '');
                if ($optionId === '') {
                    continue;
                }
                $webSearchSupportByModel[$optionId] = (bool) ($option['webSearchSupported'] ?? false);
            }

            $providers[] = [
                'id' => $id,
                'name' => $name,
                'type' => $type,
                'model' => $defaultModel,
                'defaultModel' => $defaultModel,
                'models' => $models,
                'modelOptions' => $modelOptions,
                'webSearchSupportByModel' => $webSearchSupportByModel,
                'apiKey' => $apiKey,
                'baseUri' => trim((string) ($item['baseUri'] ?? $item['baseURI'] ?? '')),
                'organization' => trim((string) ($item['organization'] ?? '')),
                'project' => trim((string) ($item['project'] ?? '')),
                'connectTimeoutSeconds' => max(0.1, (float) ($item['connectTimeoutSeconds'] ?? 15)),
                'timeoutSeconds' => max(0.1, (float) ($item['timeoutSeconds'] ?? 120)),
                'retryAttempts' => max(0, (int) ($item['retryAttempts'] ?? 2)),
                'retryBackoffMs' => max(0, (int) ($item['retryBackoffMs'] ?? 500)),
                'enabled' => $this->parseBool($item['enabled'] ?? true, true),
                'default' => $this->parseBool($item['default'] ?? false, false),
            ];
        }

        return $providers;
    }

    /**
     * @param  array<string, mixed>  $provider
     */
    private function resolveModel(array $provider, ?string $requestedModel = null): string
    {
        $models = $provider['models'] ?? [];
        if (!is_array($models) || empty($models)) {
            throw new ApiException('AI provider has no available models: '.$provider['id'], 500);
        }

        $candidate = trim((string) $requestedModel);
        if ($candidate !== '') {
            if (!in_array($candidate, $models, true)) {
                throw new ApiException(
                    'Model is not available for provider "'.$provider['id'].'": '.$candidate,
                    400
                );
            }

            return $candidate;
        }

        $defaultModel = trim((string) ($provider['defaultModel'] ?? $provider['model'] ?? ''));
        if ($defaultModel !== '' && in_array($defaultModel, $models, true)) {
            return $defaultModel;
        }

        return (string) $models[0];
    }

    /**
     * @param  mixed  $rawModels
     * @return array<int, array{id: string, webSearchSupported: bool}>
     */
    private function normalizeModelOptions($rawModels): array
    {
        if (!is_array($rawModels)) {
            return [];
        }

        $normalized = [];
        foreach ($rawModels as $item) {
            if (!is_array($item)) {
                continue;
            }

            $modelId = trim((string) ($item['id'] ?? ''));
            if ($modelId === '') {
                continue;
            }

            $normalized[] = [
                'id' => $modelId,
                'webSearchSupported' => $this->parseBool(
                    $item['webSearch'] ?? false,
                    false
                ),
            ];
        }

        return $this->dedupeModelOptions($normalized);
    }

    /**
     * @param  array<int, array<string, mixed>>  $options
     * @return array<int, array{id: string, webSearchSupported: bool}>
     */
    private function dedupeModelOptions(array $options): array
    {
        $seen = [];
        $result = [];
        foreach ($options as $option) {
            if (!is_array($option)) {
                continue;
            }

            $normalizedId = trim((string) ($option['id'] ?? ''));
            if ($normalizedId === '' || isset($seen[$normalizedId])) {
                continue;
            }

            $seen[$normalizedId] = true;
            $result[] = [
                'id' => $normalizedId,
                'webSearchSupported' => (bool) ($option['webSearchSupported'] ?? false),
            ];
        }

        return $result;
    }

    /**
     * @param  array<int, array<string, mixed>>  $options
     */
    private function hasModelOption(array $options, string $modelId): bool
    {
        $target = trim($modelId);
        if ($target === '') {
            return false;
        }

        foreach ($options as $option) {
            if (!is_array($option)) {
                continue;
            }

            if (trim((string) ($option['id'] ?? '')) === $target) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param  array<int, array<string, mixed>>  $providers
     * @return array<string, mixed>|null
     */
    private function findDefaultProvider(array $providers): ?array
    {
        foreach ($providers as $provider) {
            if (
                !empty($provider['default']) &&
                $provider['enabled'] &&
                trim((string) $provider['apiKey']) !== ''
            ) {
                return $provider;
            }
        }

        return null;
    }

    private function parseBool(mixed $value, bool $default): bool
    {
        if (is_bool($value)) {
            return $value;
        }

        $parsed = filter_var($value, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);

        return $parsed === null ? $default : $parsed;
    }

    private function normalizeType(string $type): string
    {
        $normalized = strtolower(trim($type));
        if ($normalized === '' || $normalized === 'openai') {
            return 'openai_compatible';
        }

        return $normalized;
    }

    private function defaultName(string $id): string
    {
        return match ($id) {
            'openai' => 'OpenAI',
            'deepseek' => 'DeepSeek',
            'anthropic' => 'Anthropic',
            'groq' => 'Groq',
            default => ucwords(str_replace(['-', '_'], ' ', $id)),
        };
    }
}
