<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        $this->configureApiRateLimiters();
    }

    private function configureApiRateLimiters(): void
    {
        RateLimiter::for('ai-providers', function (Request $request): Limit {
            return Limit::perMinute(30)->by($this->resolveRateLimitKey($request));
        });

        RateLimiter::for('ai-chat-stream', function (Request $request): Limit {
            return Limit::perMinute(12)->by($this->resolveRateLimitKey($request));
        });

        RateLimiter::for('maps-place-details', function (Request $request): Limit {
            return Limit::perMinute(60)->by($this->resolveRateLimitKey($request));
        });

        RateLimiter::for('maps-nearby-search', function (Request $request): Limit {
            return Limit::perMinute(40)->by($this->resolveRateLimitKey($request));
        });

        RateLimiter::for('maps-reverse-geocode', function (Request $request): Limit {
            return Limit::perMinute(60)->by($this->resolveRateLimitKey($request));
        });

        RateLimiter::for('maps-place-photo', function (Request $request): Limit {
            return Limit::perMinute(300)->by($this->resolveRateLimitKey($request));
        });
    }

    private function resolveRateLimitKey(Request $request): string
    {
        $origin = trim((string) $request->headers->get('Origin', 'unknown-origin'));
        $ip = trim((string) ($request->ip() ?: 'unknown-ip'));
        $route = trim((string) ($request->route()?->uri() ?: $request->path()));

        return implode('|', [$origin, $ip, $route]);
    }
}
