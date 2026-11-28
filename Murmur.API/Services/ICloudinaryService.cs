namespace Murmur.API.Services;

public interface ICloudinaryService
{
    bool IsConfigured { get; }
    Task<string> UploadAudioAsync(string filePath, string folder, string publicId, CancellationToken cancellationToken = default);
}
