<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    'google_maps' => [
        'server_api_key' => env('GOOGLE_MAPS_SERVER_API_KEY'),
        'timeout_seconds' => (int) env('GOOGLE_MAPS_TIMEOUT_SECONDS', 10),
        'enable_cache' => filter_var(env('GOOGLE_MAPS_ENABLE_CACHE', true), FILTER_VALIDATE_BOOL),
        'cache_ttl_seconds' => (int) env('GOOGLE_MAPS_CACHE_TTL_SECONDS', 900),
        'enable_photo_cache' => filter_var(env('GOOGLE_MAPS_ENABLE_PHOTO_CACHE', true), FILTER_VALIDATE_BOOL),
        'photo_cache_ttl_seconds' => (int) env('GOOGLE_MAPS_PHOTO_CACHE_TTL_SECONDS', 86400),
    ],

];
