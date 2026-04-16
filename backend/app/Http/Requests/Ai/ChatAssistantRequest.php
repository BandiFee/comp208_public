<?php

namespace App\Http\Requests\Ai;

use App\Http\Requests\ApiFormRequest;

class ChatAssistantRequest extends ApiFormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'message' => ['required', 'string', 'min:1', 'max:4000'],
            'history' => ['sometimes', 'array', 'max:40'],
            'history.*.role' => ['required_with:history', 'string', 'in:user,assistant'],
            'history.*.text' => ['required_with:history', 'string', 'min:1', 'max:4000'],
            'provider' => ['sometimes', 'string', 'max:100'],
            'model' => ['sometimes', 'string', 'max:120'],
            'webSearch' => ['sometimes'],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function payload(): array
    {
        return $this->validated();
    }
}
