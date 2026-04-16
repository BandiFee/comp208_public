<?php

namespace App\Support;

use RuntimeException;
use Throwable;

class ApiException extends RuntimeException
{
    public function __construct(string $message, private readonly int $statusCode = 500, ?Throwable $previous = null)
    {
        parent::__construct($message, $statusCode, $previous);
    }

    public function statusCode(): int
    {
        return $this->statusCode;
    }
}
