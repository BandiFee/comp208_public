<?php

use App\Http\Middleware\EnsureAllowedOrigin;
use App\Support\ApiException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        api: __DIR__.'/../routes/api.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->api(prepend: EnsureAllowedOrigin::class);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $toHeaderSafeMessage = static function (string $message): string {
            $normalized = preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $message);
            if (!is_string($normalized)) {
                $normalized = '';
            }
            $normalized = trim($normalized);
            if ($normalized === '') {
                return 'Unknown maps proxy error';
            }

            return mb_strimwidth($normalized, 0, 180, '...');
        };

        $buildErrorResponse = static function (Request $request, string $message, int $statusCode) use ($toHeaderSafeMessage) {
            $response = response()->json([
                'error' => true,
                'message' => $message,
                'timestamp' => now()->toIso8601String(),
            ], $statusCode);

            if ($request->is('api/v1/maps/place-photo')) {
                $response->headers->set('X-Maps-Proxy-Error', $toHeaderSafeMessage($message));
            }

            return $response;
        };

        $exceptions->render(function (ApiException $exception, Request $request) use ($buildErrorResponse) {
            if (!$request->is('api/*')) {
                return null;
            }

            $statusCode = $exception->statusCode();
            if ($statusCode < 400 || $statusCode > 599) {
                $statusCode = 500;
            }

            return $buildErrorResponse($request, $exception->getMessage(), $statusCode);
        });

        $exceptions->render(function (Throwable $exception, Request $request) use ($buildErrorResponse) {
            if (!$request->is('api/*')) {
                return null;
            }

            $statusCode = $exception instanceof HttpExceptionInterface
                ? $exception->getStatusCode()
                : (int) $exception->getCode();

            if ($statusCode < 400 || $statusCode > 599) {
                $statusCode = 500;
            }

            $message = trim($exception->getMessage());
            if ($message === '') {
                $message = 'Server error';
            }

            return $buildErrorResponse($request, $message, $statusCode);
        });
    })->create();
