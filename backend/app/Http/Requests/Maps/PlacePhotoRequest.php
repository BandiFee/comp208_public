<?php

namespace App\Http\Requests\Maps;

use App\Http\Requests\ApiFormRequest;

class PlacePhotoRequest extends ApiFormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'photoRef' => ['required', 'string', 'max:4096'],
            'maxWidth' => ['nullable', 'integer', 'min:1', 'max:1600'],
            'maxHeight' => ['nullable', 'integer', 'min:1', 'max:1600'],
        ];
    }

    public function photoRef(): string
    {
        return (string) $this->input('photoRef');
    }

    public function maxWidth(): ?int
    {
        if (!$this->filled('maxWidth')) {
            return null;
        }

        return (int) $this->input('maxWidth');
    }

    public function maxHeight(): ?int
    {
        if (!$this->filled('maxHeight')) {
            return null;
        }

        return (int) $this->input('maxHeight');
    }
}
