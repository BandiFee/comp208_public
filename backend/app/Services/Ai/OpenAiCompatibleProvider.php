<?php

namespace App\Services\Ai;

use App\Support\ApiException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

class OpenAiCompatibleProvider
{
    /**
     * @param  array<string, mixed>  $provider
     * @param  array<int, array<string, mixed>>  $messages
     * @return array<string, mixed>
     */
    public function streamRecommendations(
        array $provider,
        array $messages,
        bool $useWebSearch = false,
        ?callable $onContentDelta = null,
        ?callable $onStatus = null
    ): array {
        $this->assertProviderConfiguration($provider, $messages);

        if ($this->shouldUseResponsesWebSearch($provider, $useWebSearch)) {
            return $this->requestResponsesWebSearch($provider, $messages, $onContentDelta, $onStatus);
        }

        $parameterCandidates = $this->buildParameterCandidates($provider, $messages, $useWebSearch);
        $lastErrorMessage = null;

        foreach ($parameterCandidates as $index => $parameters) {
            [$content, $errorMessage] = $this->requestChatCompletionStream($provider, $parameters, $onContentDelta);

            if ($content !== null) {
                if (trim($content) === '') {
                    throw new ApiException('AI provider response missing message content', 502);
                }

                $recommendationPayload = $this->decodeJsonObjectFromText($content);
                if (!is_array($recommendationPayload)) {
                    throw new ApiException('AI provider output is not valid JSON', 502);
                }

                return $this->normalizeStructuredPayloadContract($recommendationPayload);
            }

            $lastErrorMessage = $errorMessage ?? 'Failed to call OpenAI API';
            $hasNext = $index < count($parameterCandidates) - 1;
            if (!$hasNext || !$this->isCompatibilityError($lastErrorMessage)) {
                throw new ApiException($lastErrorMessage, 502);
            }
        }

        throw new ApiException($lastErrorMessage ?? 'Failed to call OpenAI API', 502);
    }

    /**
     * @param  array<string, mixed>  $provider
     * @param  array<int, array<string, mixed>>  $messages
     */
    private function assertProviderConfiguration(array $provider, array $messages): void
    {
        $apiKey = trim((string) ($provider['apiKey'] ?? ''));
        $model = trim((string) ($provider['model'] ?? ''));

        if ($apiKey === '') {
            throw new ApiException('AI provider API key not configured', 500);
        }

        if ($model === '') {
            throw new ApiException('AI provider model is not configured', 500);
        }

        if (empty($messages)) {
            throw new ApiException('AI provider messages are required', 500);
        }
    }

    /**
     * @param  array<string, mixed>  $provider
     */
    private function shouldUseResponsesWebSearch(array $provider, bool $useWebSearch): bool
    {
        return $useWebSearch && strtolower(trim((string) ($provider['id'] ?? ''))) === 'openai';
    }

    /**
     * @param  array<string, mixed>  $provider
     * @param  array<int, array<string, mixed>>  $messages
     * @return array<string, mixed>
     */
    private function requestResponsesWebSearch(
        array $provider,
        array $messages,
        ?callable $onContentDelta = null,
        ?callable $onStatus = null
    ): array {
        $endpoint = $this->buildResponsesEndpoint((string) ($provider['baseUri'] ?? ''));
        $parameters = $this->buildResponsesParameters($provider, $messages);
        $response = $this->sendJsonRequest(
            $provider,
            $endpoint,
            $parameters + ['stream' => true],
            true
        );

        if (!$response->successful()) {
            throw new ApiException($this->extractErrorMessage($response), 502);
        }

        return $this->readResponsesStream($response, $onContentDelta, $onStatus);
    }

    /**
     * @param  array<string, mixed>  $provider
     * @param  array<int, array<string, mixed>>  $messages
     * @return array<string, mixed>
     */
    private function buildResponsesParameters(array $provider, array $messages): array
    {
        return [
            'model' => trim((string) ($provider['model'] ?? '')),
            'input' => $this->buildResponsesInput($messages),
            'tool_choice' => 'required',
            'tools' => [[
                'type' => 'web_search',
                'external_web_access' => true,
            ]],
            'include' => ['web_search_call.action.sources'],
            'text' => [
                'format' => [
                    'type' => 'json_schema',
                    'name' => 'chat_assistant_response',
                    'schema' => $this->buildResponseJsonSchema(),
                    'strict' => true,
                ],
            ],
        ];
    }

    /**
     * @param  array<int, array<string, mixed>>  $messages
     * @return array<int, array<string, mixed>>
     */
    private function buildResponsesInput(array $messages): array
    {
        $input = [];

        foreach ($messages as $message) {
            $role = trim((string) ($message['role'] ?? ''));
            $content = trim((string) ($message['content'] ?? ''));
            if ($content === '' || !in_array($role, ['system', 'user', 'assistant'], true)) {
                continue;
            }

            $contentType = $role === 'assistant' ? 'output_text' : 'input_text';
            $input[] = [
                'role' => $role,
                'content' => [[
                    'type' => $contentType,
                    'text' => $content,
                ]],
            ];
        }

        return $input;
    }

    /**
     * @return array<string, mixed>
     */
    private function buildResponseJsonSchema(): array
    {
        return [
            'type' => 'object',
            'additionalProperties' => false,
            'required' => ['reply', 'intent', 'recommendations'],
            'properties' => [
                'reply' => [
                    'type' => 'string',
                ],
                'intent' => [
                    'type' => 'string',
                    'enum' => ['travel', 'general'],
                ],
                'recommendations' => [
                    'type' => 'array',
                    'items' => [
                        'type' => 'object',
                        'additionalProperties' => false,
                        'required' => ['name', 'query', 'reason'],
                        'properties' => [
                            'name' => ['type' => 'string'],
                            'query' => ['type' => 'string'],
                            'reason' => ['type' => 'string'],
                        ],
                    ],
                ],
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $provider
     * @param  array<int, array<string, mixed>>  $messages
     * @return array<int, array<string, mixed>>
     */
    private function buildParameterCandidates(array $provider, array $messages, bool $useWebSearch): array
    {
        $baseParameters = [
            'model' => trim((string) ($provider['model'] ?? '')),
            'messages' => $messages,
        ];

        $parameterCandidates = [];
        if ($useWebSearch) {
            $parameterCandidates[] = $baseParameters + [
                'response_format' => ['type' => 'json_object'],
                'tools' => [['type' => 'web_search']],
            ];
        }

        $parameterCandidates[] = $baseParameters + [
            'response_format' => ['type' => 'json_object'],
        ];
        $parameterCandidates[] = $baseParameters;

        return $parameterCandidates;
    }

    /**
     * @param  array<string, mixed>  $provider
     * @param  array<string, mixed>  $parameters
     * @return array{0: string|null, 1: string|null}
     */
    private function requestChatCompletionStream(array $provider, array $parameters, ?callable $onContentDelta = null): array
    {
        $endpoint = $this->buildChatCompletionsEndpoint((string) ($provider['baseUri'] ?? ''));
        $useWebSearch = $this->parametersUseWebSearch($parameters);
        $response = $this->sendJsonRequest(
            $provider,
            $endpoint,
            $parameters + ['stream' => true],
            $useWebSearch
        );

        if (!$response->successful()) {
            $errorMessage = $this->extractErrorMessage($response);
            if (!$this->isStreamCompatibilityError($errorMessage)) {
                return [null, $errorMessage];
            }

            $response = $this->sendJsonRequest($provider, $endpoint, $parameters, $useWebSearch);

            if (!$response->successful()) {
                return [null, $this->extractErrorMessage($response)];
            }
        }

        return [$this->readChatCompletionStream($response, $onContentDelta), null];
    }

    /**
     * @param  array<string, mixed>  $provider
     */
    private function buildHttpClient(array $provider): PendingRequest
    {
        $apiKey = trim((string) ($provider['apiKey'] ?? ''));
        $organization = trim((string) ($provider['organization'] ?? ''));
        $project = trim((string) ($provider['project'] ?? ''));

        $connectTimeoutSeconds = $this->connectTimeoutSeconds($provider);
        $timeoutSeconds = max($connectTimeoutSeconds, $this->timeoutSeconds($provider));

        $client = Http::connectTimeout($connectTimeoutSeconds)
            ->timeout($timeoutSeconds)
            ->withToken($apiKey);

        if ($organization !== '') {
            $client = $client->withHeaders(['OpenAI-Organization' => $organization]);
        }
        if ($project !== '') {
            $client = $client->withHeaders(['OpenAI-Project' => $project]);
        }

        return $client;
    }

    /**
     * @param  array<string, mixed>  $provider
     * @param  array<string, mixed>  $payload
     */
    private function sendJsonRequest(array $provider, string $endpoint, array $payload, bool $useWebSearch): Response
    {
        $client = $this->buildHttpClient($provider)
            ->accept('text/event-stream, application/json')
            ->asJson()
            ->withOptions(['stream' => true]);

        $maxAttempts = $this->maxRequestAttempts($provider);

        for ($attempt = 1; $attempt <= $maxAttempts; $attempt++) {
            try {
                $response = $client->post($endpoint, $payload);
            } catch (Throwable $exception) {
                $message = $this->mapTransportExceptionMessage($exception);
                $this->logRequestFailure($provider, $endpoint, $useWebSearch, $attempt, $exception, null, $message);

                if ($attempt >= $maxAttempts || !$this->shouldRetryException($exception)) {
                    throw new ApiException($message, 502, $exception);
                }

                $this->sleepBeforeRetry($provider, $attempt);
                continue;
            }

            if ($response->successful()) {
                return $response;
            }

            $message = $this->extractErrorMessage($response);
            $this->logRequestFailure($provider, $endpoint, $useWebSearch, $attempt, null, $response->status(), $message);

            if ($attempt >= $maxAttempts || !$this->shouldRetryResponse($response)) {
                return $response;
            }

            $this->sleepBeforeRetry($provider, $attempt);
        }

        throw new ApiException('OpenAI API network error', 502);
    }

    /**
     * @return array<string, mixed>
     */
    private function readResponsesStream(
        Response $response,
        ?callable $onContentDelta = null,
        ?callable $onStatus = null
    ): array
    {
        $resource = $response->resource();
        if (!is_resource($resource)) {
            throw new ApiException('Failed to read AI provider stream', 502);
        }

        $buffer = '';
        $rawBody = '';
        $structuredText = '';
        $annotations = [];
        $sources = [];
        $completedResponse = null;
        $responseError = null;
        $latestPhase = null;
        $emitStatus = static function (string $phase) use ($onStatus, &$latestPhase): void {
            if ($onStatus === null || !in_array($phase, ['searching', 'answering'], true) || $phase === $latestPhase) {
                return;
            }

            $latestPhase = $phase;
            $onStatus($phase);
        };

        try {
            while (!feof($resource)) {
                $chunk = fread($resource, 8192);
                if ($chunk === false) {
                    throw new ApiException('Failed while streaming AI provider response body', 502);
                }
                if ($chunk === '') {
                    continue;
                }

                $rawBody .= $chunk;
                $buffer .= str_replace("\r\n", "\n", $chunk);

                while (($separatorPosition = strpos($buffer, "\n\n")) !== false) {
                    $rawEvent = substr($buffer, 0, $separatorPosition);
                    $buffer = substr($buffer, $separatorPosition + 2);

                    $event = $this->parseSseEvent($rawEvent);
                    if ($event === null) {
                        continue;
                    }

                    $eventType = (string) ($event['event'] ?? '');
                    $eventData = $event['data'] ?? null;
                    if (!is_array($eventData)) {
                        continue;
                    }

                    if (
                        $latestPhase !== 'answering'
                        && $this->shouldEmitSearchingStatus($eventType, $eventData)
                    ) {
                        $emitStatus('searching');
                    }

                    if ($eventType === 'response.output_text.delta') {
                        $delta = (string) ($eventData['delta'] ?? '');
                        if ($delta !== '') {
                            $emitStatus('answering');
                            $structuredText .= $delta;
                            if ($onContentDelta !== null) {
                                $onContentDelta($delta);
                            }
                        }
                        continue;
                    }

                    if ($eventType === 'response.output_text.annotation.added') {
                        $annotation = $this->normalizeResponseAnnotation($eventData['annotation'] ?? null);
                        if ($annotation !== null) {
                            $annotations[] = $annotation;
                        }
                        continue;
                    }

                    if ($eventType === 'response.completed') {
                        $completedResponse = is_array($eventData['response'] ?? null)
                            ? $eventData['response']
                            : $eventData;
                        continue;
                    }

                    if ($eventType === 'response.error') {
                        $responseError = trim((string) data_get($eventData, 'error.message', ''));
                    }
                }
            }

            $remainingEvent = $this->parseSseEvent($buffer);
            if ($remainingEvent !== null && is_array($remainingEvent['data'] ?? null)) {
                $eventType = (string) ($remainingEvent['event'] ?? '');
                $eventData = $remainingEvent['data'];

                if (
                    $latestPhase !== 'answering'
                    && $this->shouldEmitSearchingStatus($eventType, $eventData)
                ) {
                    $emitStatus('searching');
                }

                if ($eventType === 'response.output_text.delta') {
                    $delta = (string) ($eventData['delta'] ?? '');
                    if ($delta !== '') {
                        $emitStatus('answering');
                        $structuredText .= $delta;
                        if ($onContentDelta !== null) {
                            $onContentDelta($delta);
                        }
                    }
                } elseif ($eventType === 'response.output_text.annotation.added') {
                    $annotation = $this->normalizeResponseAnnotation($eventData['annotation'] ?? null);
                    if ($annotation !== null) {
                        $annotations[] = $annotation;
                    }
                } elseif ($eventType === 'response.completed') {
                    $completedResponse = is_array($eventData['response'] ?? null)
                        ? $eventData['response']
                        : $eventData;
                } elseif ($eventType === 'response.error') {
                    $responseError = trim((string) data_get($eventData, 'error.message', ''));
                }
            }
        } finally {
            fclose($resource);
        }

        if ($responseError !== null && $responseError !== '') {
            throw new ApiException($responseError, 502);
        }

        if ($completedResponse === null) {
            $completedResponse = $this->extractCompletedResponseFromRawBody($rawBody);
        }

        $completedText = is_array($completedResponse)
            ? $this->extractResponsesOutputText($completedResponse)
            : null;
        if (trim((string) $completedText) !== '') {
            $structuredText = (string) $completedText;
        }

        if (trim($structuredText) === '') {
            throw new ApiException('AI provider response missing message content', 502);
        }

        $payload = $this->decodeJsonObjectFromText($structuredText);
        if (!is_array($payload)) {
            throw new ApiException('AI provider output is not valid JSON', 502);
        }

        $completedAnnotations = is_array($completedResponse)
            ? $this->extractResponsesAnnotations($completedResponse)
            : [];
        $annotations = $this->mergeUrlCitations($annotations, $completedAnnotations);
        $sources = $this->mergeSources(
            is_array($completedResponse) ? $this->extractResponsesSources($completedResponse) : [],
            $annotations
        );

        return $this->normalizeStructuredPayloadContract($payload + [
            'citations' => $this->mapReplyCitations($structuredText, $payload, $annotations),
            'sources' => $sources,
        ]);
    }

    /**
     * @param  array<string, mixed>  $eventData
     */
    private function shouldEmitSearchingStatus(string $eventType, array $eventData): bool
    {
        if (str_contains($eventType, 'web_search_call')) {
            return true;
        }

        if ($eventType !== 'response.output_item.added') {
            return false;
        }

        return strtolower(trim((string) data_get($eventData, 'item.type', ''))) === 'web_search_call';
    }

    private function readChatCompletionStream(Response $response, ?callable $onContentDelta = null): string
    {
        $resource = $response->resource();
        if (!is_resource($resource)) {
            throw new ApiException('Failed to read AI provider stream', 502);
        }

        $lineBuffer = '';
        $rawBody = '';
        $content = '';

        try {
            while (!feof($resource)) {
                $chunk = fread($resource, 8192);
                if ($chunk === false) {
                    throw new ApiException('Failed while streaming AI provider response body', 502);
                }
                if ($chunk === '') {
                    continue;
                }

                $rawBody .= $chunk;
                $lineBuffer .= $chunk;
                while (($newlinePosition = strpos($lineBuffer, "\n")) !== false) {
                    $line = substr($lineBuffer, 0, $newlinePosition);
                    $lineBuffer = substr($lineBuffer, $newlinePosition + 1);
                    $delta = $this->extractContentDeltaFromStreamLine(rtrim($line, "\r"));
                    if ($delta === null || $delta === '') {
                        continue;
                    }

                    $content .= $delta;
                    if ($onContentDelta !== null) {
                        $onContentDelta($delta);
                    }
                }
            }

            $remainingDelta = $this->extractContentDeltaFromStreamLine(trim($lineBuffer));
            if ($remainingDelta !== null && $remainingDelta !== '') {
                $content .= $remainingDelta;
                if ($onContentDelta !== null) {
                    $onContentDelta($remainingDelta);
                }
            }
        } finally {
            fclose($resource);
        }

        if ($content === '') {
            $content = $this->extractContentFromResponseBody($rawBody) ?? '';
            if ($content !== '' && $onContentDelta !== null) {
                $onContentDelta($content);
            }
        }

        return $content;
    }

    /**
     * @return array{event: string, data: mixed}|null
     */
    private function parseSseEvent(string $rawEvent): ?array
    {
        $normalized = trim(str_replace("\r", '', $rawEvent));
        if ($normalized === '') {
            return null;
        }

        $lines = explode("\n", $normalized);
        $event = '';
        $dataLines = [];

        foreach ($lines as $line) {
            if ($line === '' || str_starts_with($line, ':')) {
                continue;
            }

            if (str_starts_with($line, 'event:')) {
                $event = trim(substr($line, 6));
                continue;
            }

            if (str_starts_with($line, 'data:')) {
                $dataLines[] = ltrim(substr($line, 5));
            }
        }

        if ($dataLines === []) {
            return null;
        }

        $rawData = implode("\n", $dataLines);
        $decoded = json_decode($rawData, true);
        $data = is_array($decoded) ? $decoded : $rawData;

        if ($event === '' && is_array($data)) {
            $event = trim((string) ($data['type'] ?? ''));
        }

        return [
            'event' => $event,
            'data' => $data,
        ];
    }

    /**
     * @return array<string, mixed>|null
     */
    private function extractCompletedResponseFromRawBody(string $rawBody): ?array
    {
        $buffer = str_replace("\r\n", "\n", $rawBody);

        while (($separatorPosition = strpos($buffer, "\n\n")) !== false) {
            $rawEvent = substr($buffer, 0, $separatorPosition);
            $buffer = substr($buffer, $separatorPosition + 2);

            $event = $this->parseSseEvent($rawEvent);
            if ($event === null || !is_array($event['data'] ?? null)) {
                continue;
            }

            if (($event['event'] ?? '') !== 'response.completed') {
                continue;
            }

            $data = $event['data'];

            return is_array($data['response'] ?? null) ? $data['response'] : $data;
        }

        $remainingEvent = $this->parseSseEvent($buffer);
        if ($remainingEvent !== null && is_array($remainingEvent['data'] ?? null)) {
            if (($remainingEvent['event'] ?? '') === 'response.completed') {
                $data = $remainingEvent['data'];

                return is_array($data['response'] ?? null) ? $data['response'] : $data;
            }
        }

        return null;
    }

    private function extractContentDeltaFromStreamLine(string $line): ?string
    {
        $trimmed = trim($line);
        if ($trimmed === '' || !str_starts_with($trimmed, 'data:')) {
            return null;
        }

        $payload = trim(substr($trimmed, 5));
        if ($payload === '' || $payload === '[DONE]') {
            return null;
        }

        $decoded = json_decode($payload, true);
        if (!is_array($decoded)) {
            return null;
        }

        return $this->extractContentFromDecodedPayload($decoded);
    }

    private function extractContentFromResponseBody(string $body): ?string
    {
        $trimmed = trim($body);
        if ($trimmed === '') {
            return null;
        }

        $decoded = json_decode($trimmed, true);
        if (!is_array($decoded)) {
            return null;
        }

        return $this->extractContentFromDecodedPayload($decoded);
    }

    /**
     * @param  array<string, mixed>  $decoded
     */
    private function extractContentFromDecodedPayload(array $decoded): ?string
    {
        $delta = $this->normalizeContentValue(data_get($decoded, 'choices.0.delta.content'));
        if ($delta !== null) {
            return $delta;
        }

        return $this->normalizeContentValue(data_get($decoded, 'choices.0.message.content'));
    }

    private function normalizeContentValue(mixed $value): ?string
    {
        if (is_string($value) && $value !== '') {
            return $value;
        }

        if (!is_array($value)) {
            return null;
        }

        $text = '';
        foreach ($value as $part) {
            if (!is_array($part)) {
                continue;
            }

            $partText = $part['text'] ?? null;
            if (is_string($partText) && $partText !== '') {
                $text .= $partText;
            }
        }

        return $text !== '' ? $text : null;
    }

    private function buildChatCompletionsEndpoint(string $baseUri): string
    {
        $trimmed = rtrim(trim($baseUri), '/');
        if ($trimmed === '') {
            return 'https://api.openai.com/v1/chat/completions';
        }

        if (str_ends_with($trimmed, '/chat/completions')) {
            return $trimmed;
        }

        return $trimmed.'/chat/completions';
    }

    private function buildResponsesEndpoint(string $baseUri): string
    {
        $trimmed = rtrim(trim($baseUri), '/');
        if ($trimmed === '') {
            return 'https://api.openai.com/v1/responses';
        }

        if (str_ends_with($trimmed, '/responses')) {
            return $trimmed;
        }

        if (str_ends_with($trimmed, '/chat/completions')) {
            $trimmed = substr($trimmed, 0, -strlen('/chat/completions'));
        }

        return $trimmed.'/responses';
    }

    private function extractErrorMessage(Response $response): string
    {
        $payload = $response->json();
        if (is_array($payload)) {
            $apiMessage = trim((string) data_get($payload, 'error.message', data_get($payload, 'message', '')));
            if ($apiMessage !== '') {
                return $apiMessage;
            }
        }

        $body = trim($response->body());
        if ($body !== '') {
            return mb_strimwidth($body, 0, 500, '...');
        }

        return 'Failed to call OpenAI API (HTTP '.$response->status().')';
    }

    private function isCompatibilityError(string $message): bool
    {
        $normalized = strtolower($message);

        return str_contains($normalized, 'unsupported')
            || str_contains($normalized, 'not supported')
            || str_contains($normalized, 'unknown parameter')
            || str_contains($normalized, 'response_format')
            || str_contains($normalized, 'web_search')
            || str_contains($normalized, 'web search')
            || str_contains($normalized, 'tool');
    }

    private function isStreamCompatibilityError(string $message): bool
    {
        $normalized = strtolower($message);

        return str_contains($normalized, 'stream')
            && $this->isCompatibilityError($message);
    }

    /**
     * @param  array<string, mixed>  $parameters
     */
    private function parametersUseWebSearch(array $parameters): bool
    {
        $tools = $parameters['tools'] ?? null;
        if (!is_array($tools)) {
            return false;
        }

        foreach ($tools as $tool) {
            if (!is_array($tool)) {
                continue;
            }

            if (strtolower(trim((string) ($tool['type'] ?? ''))) === 'web_search') {
                return true;
            }
        }

        return false;
    }

    /**
     * @param  array<string, mixed>  $provider
     */
    private function connectTimeoutSeconds(array $provider): float
    {
        return max(0.1, (float) ($provider['connectTimeoutSeconds'] ?? 15));
    }

    /**
     * @param  array<string, mixed>  $provider
     */
    private function timeoutSeconds(array $provider): float
    {
        return max(0.1, (float) ($provider['timeoutSeconds'] ?? 120));
    }

    /**
     * @param  array<string, mixed>  $provider
     */
    private function retryAttempts(array $provider): int
    {
        return max(0, (int) ($provider['retryAttempts'] ?? 2));
    }

    /**
     * @param  array<string, mixed>  $provider
     */
    private function maxRequestAttempts(array $provider): int
    {
        return $this->retryAttempts($provider) + 1;
    }

    /**
     * @param  array<string, mixed>  $provider
     */
    private function retryBackoffMilliseconds(array $provider): int
    {
        return max(0, (int) ($provider['retryBackoffMs'] ?? 500));
    }

    /**
     * @param  array<string, mixed>  $provider
     */
    private function sleepBeforeRetry(array $provider, int $failedAttempt): void
    {
        $baseBackoffMs = $this->retryBackoffMilliseconds($provider);
        if ($baseBackoffMs <= 0) {
            return;
        }

        $delayMs = $baseBackoffMs * max(1, ($failedAttempt * 2) - 1);
        usleep($delayMs * 1000);
    }

    private function shouldRetryException(Throwable $exception): bool
    {
        return $exception instanceof ConnectionException;
    }

    private function shouldRetryResponse(Response $response): bool
    {
        $status = $response->status();

        return $status === 408 || $status === 429 || $status >= 500;
    }

    private function mapTransportExceptionMessage(Throwable $exception): string
    {
        $message = strtolower(trim((string) $exception->getMessage()));

        if (
            str_contains($message, 'connection timed out')
            || str_contains($message, 'connect timeout')
        ) {
            return 'OpenAI API connection timed out';
        }

        if (
            str_contains($message, 'operation timed out')
            || str_contains($message, 'read timed out')
            || str_contains($message, 'idle timeout')
            || (
                str_contains($message, 'timed out')
                && !str_contains($message, 'connection timed out')
                && !str_contains($message, 'connect timeout')
            )
        ) {
            return 'OpenAI API request timed out';
        }

        return 'OpenAI API network error';
    }

    /**
     * @param  array<string, mixed>  $provider
     */
    private function logRequestFailure(
        array $provider,
        string $endpoint,
        bool $useWebSearch,
        int $attempt,
        ?Throwable $exception,
        ?int $httpStatus,
        string $message
    ): void {
        Log::warning('OpenAI request attempt failed', [
            'provider' => (string) ($provider['id'] ?? ''),
            'model' => (string) ($provider['model'] ?? ''),
            'endpoint' => $endpoint,
            'useWebSearch' => $useWebSearch,
            'attempt' => $attempt,
            'exception_class' => $exception ? $exception::class : null,
            'http_status' => $httpStatus,
            'message' => $message,
        ]);
    }

    /**
     * @return array{name: string, query: string, reason: string}|null
     */
    private function decodeJsonObjectFromText(string $text): ?array
    {
        $trimmed = trim($text);
        if ($trimmed === '') {
            return null;
        }

        $decoded = json_decode($trimmed, true);
        if (json_last_error() === JSON_ERROR_NONE) {
            if (is_string($decoded)) {
                $decodedTwice = json_decode($decoded, true);
                if (json_last_error() === JSON_ERROR_NONE && is_array($decodedTwice)) {
                    return $decodedTwice;
                }
            }
            if (is_array($decoded)) {
                return $decoded;
            }
        }

        if (preg_match('/^```(?:json)?\s*(.*?)\s*```$/is', $trimmed, $matches)) {
            $decoded = json_decode(trim($matches[1]), true);
            if (json_last_error() === JSON_ERROR_NONE && is_array($decoded)) {
                return $decoded;
            }
        }

        $start = strpos($trimmed, '{');
        $end = strrpos($trimmed, '}');
        if ($start !== false && $end !== false && $end > $start) {
            $candidate = substr($trimmed, $start, $end - $start + 1);
            $decoded = json_decode($candidate, true);
            if (json_last_error() === JSON_ERROR_NONE && is_array($decoded)) {
                return $decoded;
            }
        }

        return null;
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array{intent: string, reply: string, recommendations: array<int, array{name: string, query: string, reason: string}>, citations: array<int, array{startIndex: int, endIndex: int, url: string, title: string}>, sources: array<int, array{url: string, title: string}>}
     */
    private function normalizeStructuredPayloadContract(array $payload): array
    {
        $reply = trim((string) ($payload['reply'] ?? ''));
        if ($reply === '') {
            throw new ApiException('AI provider output does not match required response schema', 502);
        }

        $recommendations = $this->normalizeStructuredRecommendations($payload['recommendations'] ?? []);
        $intent = strtolower(trim((string) ($payload['intent'] ?? '')));
        if (!in_array($intent, ['travel', 'general'], true)) {
            $intent = $recommendations !== [] ? 'travel' : 'general';
        }

        return [
            'intent' => $intent,
            'reply' => $reply,
            'recommendations' => $recommendations,
            'citations' => $this->normalizeStructuredCitations($payload['citations'] ?? []),
            'sources' => $this->normalizeStructuredSources($payload['sources'] ?? []),
        ];
    }

    /**
     * @param  mixed  $recommendations
     * @return array<int, array{name: string, query: string, reason: string}>
     */
    private function normalizeStructuredRecommendations(mixed $recommendations): array
    {
        if (!is_array($recommendations)) {
            return [];
        }

        $normalized = [];
        $seen = [];

        foreach ($recommendations as $item) {
            if (!is_array($item)) {
                continue;
            }

            $name = trim((string) ($item['name'] ?? ''));
            $query = trim((string) ($item['query'] ?? $name));
            $reason = trim((string) ($item['reason'] ?? ''));
            if ($query === '') {
                continue;
            }

            $dedupeKey = strtolower($query);
            if (isset($seen[$dedupeKey])) {
                continue;
            }

            $seen[$dedupeKey] = true;
            $normalized[] = [
                'name' => $name !== '' ? mb_substr($name, 0, 120) : mb_substr($query, 0, 120),
                'query' => mb_substr($query, 0, 180),
                'reason' => mb_substr($reason, 0, 200),
            ];
        }

        return $normalized;
    }

    /**
     * @param  mixed  $citations
     * @return array<int, array{startIndex: int, endIndex: int, url: string, title: string}>
     */
    private function normalizeStructuredCitations(mixed $citations): array
    {
        if (!is_array($citations)) {
            return [];
        }

        $normalized = [];
        $seen = [];

        foreach ($citations as $item) {
            if (!is_array($item)) {
                continue;
            }

            $url = trim((string) ($item['url'] ?? ''));
            $startIndex = max(0, (int) ($item['startIndex'] ?? -1));
            $endIndex = max(0, (int) ($item['endIndex'] ?? -1));
            if ($url === '' || $endIndex <= $startIndex) {
                continue;
            }

            $key = implode('|', [$url, $startIndex, $endIndex, trim((string) ($item['title'] ?? ''))]);
            if (isset($seen[$key])) {
                continue;
            }

            $seen[$key] = true;
            $normalized[] = [
                'startIndex' => $startIndex,
                'endIndex' => $endIndex,
                'url' => $url,
                'title' => trim((string) ($item['title'] ?? '')),
            ];
        }

        usort($normalized, static function (array $left, array $right): int {
            return [$left['startIndex'], $left['endIndex']] <=> [$right['startIndex'], $right['endIndex']];
        });

        return $normalized;
    }

    /**
     * @param  mixed  $sources
     * @return array<int, array{url: string, title: string}>
     */
    private function normalizeStructuredSources(mixed $sources): array
    {
        if (!is_array($sources)) {
            return [];
        }

        $normalized = [];
        $seen = [];

        foreach ($sources as $item) {
            if (!is_array($item)) {
                continue;
            }

            $url = trim((string) ($item['url'] ?? ''));
            if ($url === '' || isset($seen[$url])) {
                continue;
            }

            $seen[$url] = true;
            $normalized[] = [
                'url' => $url,
                'title' => trim((string) ($item['title'] ?? '')),
            ];
        }

        return $normalized;
    }

    private function extractResponsesOutputText(array $response): ?string
    {
        $outputItems = $response['output'] ?? [];
        if (!is_array($outputItems)) {
            return null;
        }

        foreach ($outputItems as $item) {
            if (!is_array($item)) {
                continue;
            }

            $content = $item['content'] ?? null;
            if (!is_array($content)) {
                continue;
            }

            foreach ($content as $part) {
                if (!is_array($part) || ($part['type'] ?? null) !== 'output_text') {
                    continue;
                }

                $text = trim((string) ($part['text'] ?? ''));
                if ($text !== '') {
                    return $text;
                }
            }
        }

        return null;
    }

    /**
     * @return array<int, array{type: string, startIndex: int, endIndex: int, url: string, title: string}>
     */
    private function extractResponsesAnnotations(array $response): array
    {
        $annotations = [];
        $outputItems = $response['output'] ?? [];
        if (!is_array($outputItems)) {
            return [];
        }

        foreach ($outputItems as $item) {
            if (!is_array($item)) {
                continue;
            }

            $content = $item['content'] ?? null;
            if (!is_array($content)) {
                continue;
            }

            foreach ($content as $part) {
                if (!is_array($part) || ($part['type'] ?? null) !== 'output_text') {
                    continue;
                }

                foreach ((array) ($part['annotations'] ?? []) as $annotation) {
                    $normalized = $this->normalizeResponseAnnotation($annotation);
                    if ($normalized !== null) {
                        $annotations[] = $normalized;
                    }
                }
            }
        }

        return $annotations;
    }

    /**
     * @return array<int, array{url: string, title: string}>
     */
    private function extractResponsesSources(array $response): array
    {
        $sources = [];
        $this->collectResponseSources($response, $sources);

        return $sources;
    }

    /**
     * @param  array<string, mixed>  $node
     * @param  array<int, array{url: string, title: string}>  $sources
     */
    private function collectResponseSources(array $node, array &$sources): void
    {
        foreach ($node as $key => $value) {
            if ($key === 'sources' && is_array($value)) {
                foreach ($value as $source) {
                    if (!is_array($source)) {
                        continue;
                    }

                    $url = trim((string) ($source['url'] ?? ''));
                    if ($url === '') {
                        continue;
                    }

                    $sources[] = [
                        'url' => $url,
                        'title' => trim((string) ($source['title'] ?? '')),
                    ];
                }
                continue;
            }

            if (is_array($value)) {
                $this->collectResponseSources($value, $sources);
            }
        }
    }

    /**
     * @return array{type: string, startIndex: int, endIndex: int, url: string, title: string}|null
     */
    private function normalizeResponseAnnotation(mixed $annotation): ?array
    {
        if (!is_array($annotation) || ($annotation['type'] ?? null) !== 'url_citation') {
            return null;
        }

        $url = trim((string) ($annotation['url'] ?? ''));
        $startIndex = (int) ($annotation['start_index'] ?? -1);
        $endIndex = (int) ($annotation['end_index'] ?? -1);
        if ($url === '' || $startIndex < 0 || $endIndex <= $startIndex) {
            return null;
        }

        return [
            'type' => 'url_citation',
            'startIndex' => $startIndex,
            'endIndex' => $endIndex,
            'url' => $url,
            'title' => trim((string) ($annotation['title'] ?? '')),
        ];
    }

    /**
     * @param  array<int, array{type: string, startIndex: int, endIndex: int, url: string, title: string}>  $streamAnnotations
     * @param  array<int, array{type: string, startIndex: int, endIndex: int, url: string, title: string}>  $completedAnnotations
     * @return array<int, array{type: string, startIndex: int, endIndex: int, url: string, title: string}>
     */
    private function mergeUrlCitations(array $streamAnnotations, array $completedAnnotations): array
    {
        $merged = [];
        $seen = [];

        foreach (array_merge($streamAnnotations, $completedAnnotations) as $annotation) {
            $key = implode('|', [
                $annotation['url'],
                $annotation['title'],
                $annotation['startIndex'],
                $annotation['endIndex'],
            ]);
            if (isset($seen[$key])) {
                continue;
            }

            $seen[$key] = true;
            $merged[] = $annotation;
        }

        usort($merged, static function (array $left, array $right): int {
            return [$left['startIndex'], $left['endIndex']] <=> [$right['startIndex'], $right['endIndex']];
        });

        return $merged;
    }

    /**
     * @param  array<int, array{url: string, title: string}>  $sources
     * @param  array<int, array{type: string, startIndex: int, endIndex: int, url: string, title: string}>  $annotations
     * @return array<int, array{url: string, title: string}>
     */
    private function mergeSources(array $sources, array $annotations): array
    {
        $merged = [];
        $seen = [];

        foreach ($sources as $source) {
            $url = trim((string) ($source['url'] ?? ''));
            if ($url === '' || isset($seen[$url])) {
                continue;
            }

            $seen[$url] = true;
            $merged[] = [
                'url' => $url,
                'title' => trim((string) ($source['title'] ?? '')),
            ];
        }

        foreach ($annotations as $annotation) {
            $url = $annotation['url'];
            if ($url === '' || isset($seen[$url])) {
                continue;
            }

            $seen[$url] = true;
            $merged[] = [
                'url' => $url,
                'title' => $annotation['title'],
            ];
        }

        return $merged;
    }

    /**
     * @param  array<string, mixed>  $payload
     * @param  array<int, array{type: string, startIndex: int, endIndex: int, url: string, title: string}>  $annotations
     * @return array<int, array{startIndex: int, endIndex: int, url: string, title: string}>
     */
    private function mapReplyCitations(string $structuredText, array $payload, array $annotations): array
    {
        $reply = trim((string) ($payload['reply'] ?? ''));
        if ($reply === '' || $annotations === []) {
            return [];
        }

        $rawReplyBounds = $this->locateJsonStringValueBounds($structuredText, 'reply');
        if ($rawReplyBounds === null) {
            return [];
        }

        [$rawStart, $rawEnd] = $rawReplyBounds;
        $rawSlice = substr($structuredText, $rawStart, $rawEnd - $rawStart);
        $replyMapping = $this->buildDecodedIndexMap($rawSlice);
        if ($replyMapping === null) {
            return [];
        }

        $citations = [];
        $seen = [];

        foreach ($annotations as $annotation) {
            $annotationStart = max($rawStart, $annotation['startIndex']);
            $annotationEnd = min($rawEnd, $annotation['endIndex']);
            if ($annotationEnd <= $annotationStart) {
                continue;
            }

            $relativeStart = $annotationStart - $rawStart;
            $relativeEnd = $annotationEnd - $rawStart;

            $decodedIndices = [];
            for ($index = $relativeStart; $index < $relativeEnd; $index++) {
                if (array_key_exists($index, $replyMapping['rawToDecoded'])) {
                    $decodedIndices[] = $replyMapping['rawToDecoded'][$index];
                }
            }

            if ($decodedIndices === []) {
                continue;
            }

            $startIndex = max(0, min($decodedIndices));
            $endIndex = min($replyMapping['decodedLength'], max($decodedIndices) + 1);
            if ($endIndex <= $startIndex) {
                continue;
            }

            $key = implode('|', [$annotation['url'], $annotation['title'], $startIndex, $endIndex]);
            if (isset($seen[$key])) {
                continue;
            }

            $seen[$key] = true;
            $citations[] = [
                'startIndex' => $startIndex,
                'endIndex' => $endIndex,
                'url' => $annotation['url'],
                'title' => $annotation['title'],
            ];
        }

        usort($citations, static function (array $left, array $right): int {
            return [$left['startIndex'], $left['endIndex']] <=> [$right['startIndex'], $right['endIndex']];
        });

        return $citations;
    }

    /**
     * @return array{0: int, 1: int}|null
     */
    private function locateJsonStringValueBounds(string $json, string $key): ?array
    {
        if (!preg_match('/"'.preg_quote($key, '/').'"\s*:\s*"/', $json, $matches, PREG_OFFSET_CAPTURE)) {
            return null;
        }

        $matchedText = (string) ($matches[0][0] ?? '');
        $matchOffset = (int) ($matches[0][1] ?? -1);
        if ($matchOffset < 0) {
            return null;
        }

        $contentStart = $matchOffset + strlen($matchedText);
        $length = strlen($json);
        $escaped = false;

        for ($index = $contentStart; $index < $length; $index++) {
            $character = $json[$index];

            if ($escaped) {
                $escaped = false;
                continue;
            }

            if ($character === '\\') {
                $escaped = true;
                continue;
            }

            if ($character === '"') {
                return [$contentStart, $index];
            }
        }

        return null;
    }

    /**
     * @return array{decodedLength: int, rawToDecoded: array<int, int>}|null
     */
    private function buildDecodedIndexMap(string $rawValue): ?array
    {
        $rawLength = strlen($rawValue);
        $decodedLength = 0;
        $rawToDecoded = [];

        for ($index = 0; $index < $rawLength; $index++) {
            $character = $rawValue[$index];
            $rawToDecoded[$index] = $decodedLength;

            if ($character !== '\\') {
                $decodedLength++;
                continue;
            }

            $nextCharacter = $rawValue[$index + 1] ?? '';
            if ($nextCharacter === 'u' && strlen(substr($rawValue, $index, 6)) === 6) {
                for ($offset = 1; $offset <= 5 && $index + $offset < $rawLength; $offset++) {
                    $rawToDecoded[$index + $offset] = $decodedLength;
                }
                $index += 5;
                $decodedLength++;
                continue;
            }

            if ($nextCharacter !== '' && $index + 1 < $rawLength) {
                $rawToDecoded[$index + 1] = $decodedLength;
                $index++;
            }

            $decodedLength++;
        }

        return [
            'decodedLength' => $decodedLength,
            'rawToDecoded' => $rawToDecoded,
        ];
    }
}
