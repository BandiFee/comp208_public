<?php

use App\Http\Controllers\AiController;
use Illuminate\Support\Facades\Route;

Route::prefix('ai')->group(function (): void {
    Route::get('/providers', [AiController::class, 'providers'])
        ->middleware('throttle:ai-providers');

    Route::post('/chat/stream', [AiController::class, 'chatStream'])
        ->middleware('throttle:ai-chat-stream');
});
