Pod::Spec.new do |s|
  s.name           = 'MarginNative'
  s.version        = '0.1.0'
  s.summary        = 'Margin native pieces'
  s.description    = 'A small HTTP server, LAN addresses and files opened from other apps.'
  s.author         = 'Margin'
  s.homepage       = 'https://github.com/Mr-R-e-X/pdf-reader'
  s.license        = 'MIT'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,m,swift}'
end
