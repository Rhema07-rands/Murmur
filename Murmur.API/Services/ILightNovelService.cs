using Murmur.API.Models;

namespace Murmur.API.Services;

public interface ILightNovelService
{
    Task<NovelUploadResponse> UploadNovelAsync(string title, string? author, IReadOnlyList<DocumentSection> chapters, string? userId = null, Action<int, int>? onProgress = null, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<NovelSummary>> ListNovelsAsync(string? userId = null, CancellationToken cancellationToken = default);
    Task<NovelSummary?> GetNovelAsync(string novelId, string? userId = null, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<NovelChapterSummary>> ListChaptersAsync(string novelId, CancellationToken cancellationToken = default);
    Task<NovelChapterDetail?> GetChapterAsync(string novelId, int chapterIndex, CancellationToken cancellationToken = default);
    Task<bool> UpdateReadingProgressAsync(string novelId, int chapterIndex, CancellationToken cancellationToken = default);
    Task<bool> SaveChapterAudioAsync(string novelId, int chapterIndex, string audioUrl, string voiceId, CancellationToken cancellationToken = default);
    Task<bool> DeleteNovelAsync(string novelId, string? userId = null, CancellationToken cancellationToken = default);
}
