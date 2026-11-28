namespace Murmur.API.Models;

public sealed record NovelSummary(
    string Id,
    string Title,
    string? Author,
    int TotalChapters,
    long TotalCharacters,
    int LastReadChapter,
    string? CoverColor,
    DateTime UploadedAtUtc
);

public sealed record NovelChapterSummary(
    int ChapterIndex,
    string Title,
    int CharacterCount,
    string? AudioUrl = null,
    string? AudioVoiceId = null
);

public sealed record NovelChapterDetail(
    string NovelId,
    int ChapterIndex,
    string Title,
    string Content,
    int CharacterCount,
    int TotalChapters,
    string? AudioUrl = null,
    string? AudioVoiceId = null
);

public sealed record NovelUploadResponse(
    string Id,
    string Title,
    string? Author,
    int TotalChapters,
    long TotalCharacters,
    string Message
);

public sealed record UpdateReadingProgressRequest(
    int ChapterIndex
);

public sealed record NovelImportJobStatus(
    string JobId,
    string Status, // "processing", "completed", "failed"
    int ProgressPercent,
    string Stage, // "dissecting", "saving", "completed"
    int ProcessedChapters,
    int TotalChapters,
    string? NovelId,
    string? Title,
    string? Error
);

public sealed record GenerateBatchChaptersRequest(
    List<int> ChapterIndices,
    string? VoiceId = null
);

public sealed record BatchAudioJobStatus(
    string JobId,
    string NovelId,
    string Status, // "processing", "completed", "failed", "cancelled"
    int ProgressPercent,
    int CompletedChapters,
    int TotalChapters,
    int? CurrentChapterIndex,
    string? CurrentChapterTitle,
    int FailedCount,
    string? Error
);
