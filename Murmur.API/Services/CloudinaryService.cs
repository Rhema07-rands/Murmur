using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Murmur.API.Services;

public sealed class CloudinaryService : ICloudinaryService
{
    private readonly HttpClient _httpClient;
    private readonly string _cloudName;
    private readonly string _apiKey;
    private readonly string _apiSecret;

    public CloudinaryService(HttpClient httpClient, IConfiguration configuration)
    {
        _httpClient = httpClient;
        var rawCloudName = configuration["Cloudinary:CloudName"] 
            ?? Environment.GetEnvironmentVariable("CLOUDINARY_CLOUD_NAME") 
            ?? Environment.GetEnvironmentVariable("Cloudinary__CloudName") 
            ?? "murmur";
        _cloudName = string.IsNullOrWhiteSpace(rawCloudName) ? "murmur" : rawCloudName.Trim();
        _apiKey = (configuration["Cloudinary:ApiKey"] ?? Environment.GetEnvironmentVariable("CLOUDINARY_API_KEY") ?? "").Trim();
        _apiSecret = (configuration["Cloudinary:ApiSecret"] ?? Environment.GetEnvironmentVariable("CLOUDINARY_API_SECRET") ?? "").Trim();
    }

    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(_cloudName) &&
        !string.IsNullOrWhiteSpace(_apiKey) &&
        !string.IsNullOrWhiteSpace(_apiSecret);

    public async Task<string> UploadAudioAsync(
        string filePath,
        string folder,
        string publicId,
        CancellationToken cancellationToken = default)
    {
        if (!IsConfigured)
        {
            throw new InvalidOperationException(
                "Cloudinary CloudName is not configured. Please add your Cloudinary Cloud Name in settings (Cloudinary:CloudName).");
        }

        var timestamp = DateTimeOffset.UtcNow.ToUnixTimeSeconds().ToString();

        // Parameters must be sorted alphabetically for Cloudinary signature
        var signParams = new SortedDictionary<string, string>(StringComparer.Ordinal)
        {
            ["folder"] = folder,
            ["overwrite"] = "true",
            ["public_id"] = publicId,
            ["timestamp"] = timestamp
        };

        var toSign = string.Join("&", signParams.Select(kvp => $"{kvp.Key}={kvp.Value}")) + _apiSecret;
        var sigBytes = SHA1.HashData(Encoding.UTF8.GetBytes(toSign));
        var signature = Convert.ToHexString(sigBytes).ToLowerInvariant();

        using var form = new MultipartFormDataContent();
        await using var fileStream = File.OpenRead(filePath);
        using var fileContent = new StreamContent(fileStream);
        fileContent.Headers.ContentType = new MediaTypeHeaderValue("audio/mpeg");

        form.Add(fileContent, "file", Path.GetFileName(filePath));
        form.Add(new StringContent(_apiKey), "api_key");
        form.Add(new StringContent(timestamp), "timestamp");
        form.Add(new StringContent(signature), "signature");
        form.Add(new StringContent(folder), "folder");
        form.Add(new StringContent(publicId), "public_id");
        form.Add(new StringContent("true"), "overwrite");

        // Cloudinary uses /video/upload for audio files (.mp3)
        var url = $"https://api.cloudinary.com/v1_1/{Uri.EscapeDataString(_cloudName)}/video/upload";
        using var response = await _httpClient.PostAsync(url, form, cancellationToken);
        var body = await response.Content.ReadAsStringAsync(cancellationToken);

        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException($"Cloudinary upload failed ({(int)response.StatusCode}): {body}");
        }

        using var doc = JsonDocument.Parse(body);
        if (doc.RootElement.TryGetProperty("secure_url", out var urlEl))
        {
            return urlEl.GetString() ?? throw new InvalidOperationException("Cloudinary returned empty secure_url.");
        }

        throw new InvalidOperationException("Cloudinary response did not include secure_url.");
    }
}
