import AVFoundation

// Emit mono floats so the same resampler can handle both macOS voice formats.
let synth = AVSpeechSynthesizer()
let utterance = AVSpeechUtterance(string: CommandLine.arguments[1])
guard let voice = AVSpeechSynthesisVoice(language: "th-TH") else { exit(1) }
utterance.voice = voice
utterance.rate = 0.43
synth.write(utterance) { buffer in
    guard let pcm = buffer as? AVAudioPCMBuffer, pcm.frameLength > 0 else { exit(0) }
    if let data = pcm.floatChannelData {
        FileHandle.standardOutput.write(Data(bytes: data[0], count: Int(pcm.frameLength) * 4))
    } else if let data = pcm.int16ChannelData {
        let converted = (0..<Int(pcm.frameLength)).map { Float(data[0][$0]) / 32768 }
        FileHandle.standardOutput.write(converted.withUnsafeBytes { Data($0) })
    } else {
        exit(1)
    }
    FileHandle.standardError.write(Data("\(Int(pcm.format.sampleRate))\n".utf8))
}
RunLoop.main.run()
