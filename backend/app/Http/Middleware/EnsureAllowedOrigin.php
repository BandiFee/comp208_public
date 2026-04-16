<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureAllowedOrigin
{
    public function handle(Request $request, Closure $next): Response
    {
        if ($request->isMethod('OPTIONS')) {
            return $next($request);
        }

        $origin = $this->resolveRequestOrigin($request);
        if ($origin === '') {
            return $this->errorResponse('Origin header is required', 403);
        }

        if (!in_array($origin, $this->allowedOrigins(), true)) {
            return $this->errorResponse('Origin not allowed', 403);
        }

        return $next($request);
    }

    /**
     * @return array<int, string>
     */
    private function allowedOrigins(): array
    {
        $origins = config('cors.allowed_origins', ['http://localhost:5173']);
        if (is_string($origins)) {
            $origins = explode(',', $origins);
        }
        if (!is_array($origins)) {
            $origins = ['http://localhost:5173'];
        }

        $origins = array_map(static fn (mixed $origin): string => trim((string) $origin), $origins);

        return array_values(array_filter($origins, static fn (string $origin): bool => $origin !== ''));
    }

    private function resolveRequestOrigin(Request $request): string
    {
        $origin = trim((string) $request->headers->get('Origin', ''));
        if ($origin !== '') {
            return $origin;
        }

        $referer = trim((string) $request->headers->get('Referer', ''));
        if ($referer === '') {
            return '';
        }

        $parts = parse_url($referer);
        if (!is_array($parts)) {
            return '';
        }

        $scheme = trim((string) ($parts['scheme'] ?? ''));
        $host = trim((string) ($parts['host'] ?? ''));
        $port = $parts['port'] ?? null;

        if ($scheme === '' || $host === '') {
            return '';
        }

        $originFromReferer = $scheme.'://'.$host;
        if ($port !== null && $port !== '') {
            $originFromReferer .= ':'.$port;
        }

        return $originFromReferer;
    }

    private function errorResponse(string $message, int $statusCode): Response
    {
        return response()->json([
            'error' => true,
            'message' => $message,
            'timestamp' => now()->toIso8601String(),
        ], $statusCode);
    }
}
