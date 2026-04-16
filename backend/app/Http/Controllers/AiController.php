<?php

namespace App\Http\Controllers;

use App\Http\Requests\Ai\ChatAssistantRequest;
use App\Services\Ai\AiProvidersService;
use App\Services\Ai\ChatAssistant\ChatAssistantService;
use App\Support\ApiException;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;

class AiController extends Controller
{
    public function __construct(
        private readonly AiProvidersService $aiProvidersService,
        private readonly ChatAssistantService $chatAssistantService
    ) {}

    public function providers(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => $this->aiProvidersService->execute(),
        ]);
    }

    public function chatStream(ChatAssistantRequest $request): StreamedResponse
    {
        $this->disableStreamExecutionTimeout();
        $executionContext = $this->chatAssistantService->prepareStreamExecution($request->payload());

        return response()->stream(function () use ($executionContext): void {
            $this->disableStreamExecutionTimeout();

            $emit = static function (string $event, array $data): void {
                echo 'event: '.$event."\n";
                echo 'data: '.json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)."\n\n";

                if (function_exists('ob_flush')) {
                    @ob_flush();
                }
                flush();
            };

            try {
                $this->chatAssistantService->streamPreparedExecution($executionContext, $emit);
            } catch (\Throwable $exception) {
                if (!$exception instanceof ApiException) {
                    report($exception);
                }

                $message = $exception instanceof ApiException
                    ? (trim((string) $exception->getMessage()) ?: 'Assistant request failed')
                    : 'Assistant request failed';

                $emit('error', ['message' => $message]);
            }
        }, 200, [
            'Content-Type' => 'text/event-stream',
            'Cache-Control' => 'no-cache',
            'X-Accel-Buffering' => 'no',
        ]);
    }

    private function disableStreamExecutionTimeout(): void
    {
        if (function_exists('ignore_user_abort')) {
            @ignore_user_abort(true);
        }

        if (function_exists('set_time_limit')) {
            @set_time_limit(0);
        }

        @ini_set('max_execution_time', '0');
    }
}
