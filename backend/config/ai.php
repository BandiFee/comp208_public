<?php

return [
    'providers' => [
        [
            'id' => 'github',
            'name' => 'GitHub_Model',
            'type' => 'openai_compatible',
            'apiKey' => env('GITHUB_API_KEY', ''),
            'model' => 'openai/gpt-4o-mini',
            'models' => [
                ['id' => 'openai/gpt-4o-mini', 'webSearch' => false],
                ['id' => 'openai/gpt-4.1', 'webSearch' => false],
            ],
            'default' => false,
            'enabled' => true,
            'baseUri' => 'https://models.github.ai/inference',
            'organization' => '',
            'project' => '',
        ],
        [
            'id' => 'openai',
            'name' => 'OpenAI',
            'type' => 'openai_compatible',
            'apiKey' => env('OPENAI_API_KEY', ''),
            'model' => 'gpt-5.4',
            'models' => [
                ['id' => 'gpt-5.4', 'webSearch' => true],
            ],
            'default' => true,
            'enabled' => true,
            'baseUri' => 'https://api.openai.com/v1',
            'organization' => '',
            'project' => '',
            'connectTimeoutSeconds' => (float) env('OPENAI_CONNECT_TIMEOUT_SECONDS', 5),
            'timeoutSeconds' => (float) env('OPENAI_TIMEOUT_SECONDS', 15),
            'retryAttempts' => (int) env('OPENAI_RETRY_ATTEMPTS', 2),
            'retryBackoffMs' => (int) env('OPENAI_RETRY_BACKOFF_MS', 500),
        ],
    ],
];
