package com.vibe.social

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

/**
 * Native Android & Huawei (AppGallery / HarmonyOS Android-compatible) app for VibeLife.
 * Supports Newsfeed, Vibes, Holy Bible & Trivia, Group Video Rooms, 1-on-1 Video Calls,
 * Live Broadcasts, audio playback, and file uploads with zero Google Play Services dependency.
 */
class MainActivity : ComponentActivity() {

    private lateinit var rootContainer: FrameLayout
    private lateinit var errorOverlay: LinearLayout
    private lateinit var webView: WebView
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null

    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null
    private var pendingPermissionRequest: PermissionRequest? = null
    private var pendingPermissionSourceWebView: WebView? = null
    private var isPermissionDialogActive = false
    private val queuedPermissionRequests = mutableListOf<Pair<WebView, PermissionRequest>>()
    private var audioManager: AudioManager? = null
    private var previousAudioMode: Int? = null
    private var ownsCommunicationAudioMode = false
    private var isAudioCaptureActive = false
    private var isVideoCaptureActive = false
    private var tempPopupWebView: WebView? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private var popupCleanupRunnable: Runnable? = null

    private val allowedHost = "vibelife-life.sibusisozungou.workers.dev"
    private val vibeBaseUrl = "https://$allowedHost"
    private val mediaBridgeName = "VibeMediaBridge"
    private val mediaBridgeMessageType = "vibelife:media-state"
    private val mediaBridgeMaxBytes = 256
    private val allowedBridgeOrigins = setOf(vibeBaseUrl)
    private val expectedBridgeKeys = setOf("type", "audioActive", "videoActive")
    private var isMediaBridgeActive = false
    private val allowedExternalSchemes = setOf("https", "mailto", "tel")
    private val brandBgColor = Color.parseColor("#080E1A")
    private var lastSafeUrl = "$vibeBaseUrl/app"

    private val permissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { results ->
            isPermissionDialogActive = false
            val pending = pendingPermissionRequest
            val pendingSource = pendingPermissionSourceWebView
            pendingPermissionRequest = null
            pendingPermissionSourceWebView = null

            val promptedPermissions = results.keys
            if (pending != null && pendingSource != null) {
                if (isFinishing || isDestroyed || !::webView.isInitialized || pendingSource !== webView) {
                    safeDenyPermissionRequest(pending)
                } else {
                    resolveWebPermissionRequest(pendingSource, pending, allowPrompt = false)
                }
            }

            if (queuedPermissionRequests.isNotEmpty()) {
                val queued = queuedPermissionRequests.toList()
                queuedPermissionRequests.clear()
                for ((source, req) in queued) {
                    if (isFinishing || isDestroyed || !::webView.isInitialized || source !== webView) {
                        safeDenyPermissionRequest(req)
                        continue
                    }
                    val needsUnpromptedPermission = req.resources.any { resource ->
                        when (resource) {
                            PermissionRequest.RESOURCE_VIDEO_CAPTURE ->
                                !hasPermission(Manifest.permission.CAMERA) &&
                                    Manifest.permission.CAMERA !in promptedPermissions
                            PermissionRequest.RESOURCE_AUDIO_CAPTURE ->
                                !hasPermission(Manifest.permission.RECORD_AUDIO) &&
                                    Manifest.permission.RECORD_AUDIO !in promptedPermissions
                            else -> false
                        }
                    }
                    if (needsUnpromptedPermission && !isPermissionDialogActive) {
                        resolveWebPermissionRequest(source, req, allowPrompt = true)
                    } else if (needsUnpromptedPermission && isPermissionDialogActive) {
                        queuedPermissionRequests.add(source to req)
                    } else {
                        resolveWebPermissionRequest(source, req, allowPrompt = false)
                    }
                }
            }
        }

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode != Activity.RESULT_OK) {
                fileUploadCallback?.onReceiveValue(null)
            } else {
                val uris = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
                if (uris != null && uris.isNotEmpty()) {
                    fileUploadCallback?.onReceiveValue(uris)
                } else {
                    val clipData = result.data?.clipData
                    if (clipData != null && clipData.itemCount > 0) {
                        val items = Array(clipData.itemCount) { i -> clipData.getItemAt(i).uri }
                        fileUploadCallback?.onReceiveValue(items)
                    } else {
                        val single = result.data?.data
                        fileUploadCallback?.onReceiveValue(if (single != null) arrayOf(single) else null)
                    }
                }
            }
            fileUploadCallback = null
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(brandBgColor),
            navigationBarStyle = SystemBarStyle.dark(brandBgColor)
        )

        audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager

        val initialUrl = resolveStartUrl(intent)
        lastSafeUrl = initialUrl

        rootContainer = FrameLayout(this).apply {
            setBackgroundColor(brandBgColor)
        }

        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, windowInsets ->
            if (customView != null) {
                view.setPadding(0, 0, 0, 0)
            } else {
                val bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() or
                        WindowInsetsCompat.Type.displayCutout() or
                        WindowInsetsCompat.Type.ime()
                )
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            }
            WindowInsetsCompat.CONSUMED
        }

        webView = createConfiguredWebView()
        errorOverlay = createErrorOverlay()

        rootContainer.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        rootContainer.addView(
            errorOverlay,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )

        setContentView(rootContainer)
        webView.loadUrl(initialUrl)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (customView != null) {
                    hideCustomView()
                } else if (::webView.isInitialized && webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createConfiguredWebView(): WebView {
        val targetWebView = WebView(this)
        targetWebView.apply {
            setBackgroundColor(brandBgColor)

            CookieManager.getInstance().setAcceptCookie(true)
            // Preserved intentionally until Firebase Auth & cross-origin OAuth flows are verified on device
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)

            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                mediaPlaybackRequiresUserGesture = false
                allowFileAccess = false
                allowContentAccess = false
                loadWithOverviewMode = true
                useWideViewPort = true
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                setSupportMultipleWindows(true)
                cacheMode = WebSettings.LOAD_DEFAULT
            }

            registerMediaStateBridge(targetWebView)

            setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
                if (url.startsWith("data:") || url.startsWith("blob:")) {
                    Toast.makeText(
                        this@MainActivity,
                        "Save from browser share menu or open in Chrome for blob exports.",
                        Toast.LENGTH_SHORT
                    ).show()
                    return@setDownloadListener
                }
                val uri = parseUriSafe(url)
                if (uri == null || !isHttpsUri(uri)) {
                    Toast.makeText(
                        this@MainActivity,
                        "Blocked unsupported download link.",
                        Toast.LENGTH_SHORT
                    ).show()
                    return@setDownloadListener
                }
                if (!isAllowedInternalUri(uri)) {
                    openExternalUri(uri)
                    return@setDownloadListener
                }
                try {
                    val rawFilename = URLUtil.guessFileName(uri.toString(), contentDisposition, mimeType)
                    val safeFilename = rawFilename
                        .replace(Regex("[^A-Za-z0-9._-]"), "_")
                        .trimStart('.')
                        .ifBlank { "vibelife_download" }
                        .take(120)
                    val request = DownloadManager.Request(uri).apply {
                        setMimeType(mimeType)
                        if (!userAgent.isNullOrBlank()) {
                            addRequestHeader("User-Agent", userAgent)
                        }
                        val cookies = CookieManager.getInstance().getCookie(uri.toString())
                        if (!cookies.isNullOrBlank()) {
                            addRequestHeader("Cookie", cookies)
                        }
                        setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeFilename)
                        } else {
                            setDestinationInExternalFilesDir(
                                this@MainActivity,
                                Environment.DIRECTORY_DOWNLOADS,
                                safeFilename
                            )
                        }
                    }
                    val dm = getSystemService(Context.DOWNLOAD_SERVICE) as? DownloadManager
                        ?: throw IllegalStateException("DownloadManager unavailable")
                    dm.enqueue(request)
                    Toast.makeText(this@MainActivity, "Downloading to Downloads...", Toast.LENGTH_SHORT).show()
                } catch (_: Exception) {
                    if (!openExternalUri(uri)) {
                        Toast.makeText(
                            this@MainActivity,
                            "Unable to download this file.",
                            Toast.LENGTH_SHORT
                        ).show()
                    }
                }
            }

            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val uri = request?.url ?: return false
                    if (isAllowedInternalUri(uri)) {
                        return false
                    }
                    // Prevent subframes/ads from triggering external apps or dialer intents
                    if (!request.isForMainFrame) {
                        return true
                    }
                    val scheme = uri.scheme?.lowercase()
                    if ((scheme == "mailto" || scheme == "tel") && !request.hasGesture()) {
                        return true
                    }
                    openExternalUri(uri)
                    return true
                }

                override fun onPageStarted(
                    view: WebView?,
                    url: String?,
                    favicon: Bitmap?
                ) {
                    if (!::webView.isInitialized || view === webView) {
                        resetNativeMediaState()
                    }
                    val parsed = parseUriSafe(url)
                    if (parsed != null && isAllowedInternalUri(parsed)) {
                        lastSafeUrl = parsed.toString()
                        errorOverlay.visibility = View.GONE
                    }
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?
                ) {
                    if (request?.isForMainFrame != true) return
                    val failedUri = request.url
                    if (failedUri != null && isAllowedInternalUri(failedUri)) {
                        lastSafeUrl = failedUri.toString()
                    }
                    errorOverlay.visibility = View.VISIBLE
                }

                override fun onRenderProcessGone(
                    view: WebView?,
                    detail: RenderProcessGoneDetail?
                ): Boolean {
                    runOnUiThread {
                        if (isFinishing || isDestroyed) return@runOnUiThread
                        if (view != null && ::webView.isInitialized && view !== webView) {
                            destroyWebViewSafely(view)
                            return@runOnUiThread
                        }
                        val crashed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            detail?.didCrash() == true
                        } else {
                            false
                        }
                        clearPendingAndQueuedPermissions()
                        fileUploadCallback?.onReceiveValue(null)
                        fileUploadCallback = null
                        resetNativeMediaState()
                        hideCustomView()
                        cleanupTempPopupWebView()

                        val deadView = view ?: if (::webView.isInitialized) webView else null
                        if (deadView != null) {
                            destroyWebViewSafely(deadView)
                        }

                        val rebuilt = createConfiguredWebView()
                        webView = rebuilt
                        rootContainer.addView(
                            rebuilt,
                            0,
                            FrameLayout.LayoutParams(
                                FrameLayout.LayoutParams.MATCH_PARENT,
                                FrameLayout.LayoutParams.MATCH_PARENT
                            )
                        )
                        errorOverlay.visibility = View.GONE
                        Toast.makeText(
                            this@MainActivity,
                            if (crashed) "Reloading VibeLife after a display issue..." else "Reloading VibeLife...",
                            Toast.LENGTH_SHORT
                        ).show()
                        rebuilt.loadUrl(lastSafeUrl)
                    }
                    return true
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest) {
                    runOnUiThread {
                        resolveWebPermissionRequest(targetWebView, request, allowPrompt = true)
                    }
                }

                override fun onPermissionRequestCanceled(request: PermissionRequest?) {
                    runOnUiThread {
                        if (request == null) return@runOnUiThread
                        if (request == pendingPermissionRequest) {
                            pendingPermissionRequest = null
                            pendingPermissionSourceWebView = null
                        }
                        queuedPermissionRequests.removeAll { it.second == request }
                    }
                }

                override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                    if (isFinishing || isDestroyed) {
                        safeInvokeCustomViewHidden(callback)
                        return
                    }
                    val fullscreenView = view ?: run {
                        safeInvokeCustomViewHidden(callback)
                        return
                    }
                    if (customView != null) {
                        safeInvokeCustomViewHidden(callback)
                        return
                    }
                    customView = fullscreenView
                    customViewCallback = callback
                    fullscreenView.setBackgroundColor(Color.BLACK)
                    if (::webView.isInitialized) {
                        webView.visibility = View.GONE
                    }
                    rootContainer.addView(
                        fullscreenView,
                        FrameLayout.LayoutParams(
                            FrameLayout.LayoutParams.MATCH_PARENT,
                            FrameLayout.LayoutParams.MATCH_PARENT
                        )
                    )
                    val controller = WindowInsetsControllerCompat(window, rootContainer)
                    controller.systemBarsBehavior =
                        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    controller.hide(WindowInsetsCompat.Type.systemBars())
                    ViewCompat.requestApplyInsets(rootContainer)
                    updateKeepScreenOn()
                }

                override fun onHideCustomView() {
                    hideCustomView()
                }

                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    val callback = filePathCallback ?: return false
                    fileUploadCallback?.onReceiveValue(null)
                    fileUploadCallback = callback
                    val intent = fileChooserParams?.createIntent()
                        ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "*/*"
                            putExtra(
                                Intent.EXTRA_MIME_TYPES,
                                arrayOf(
                                    "image/*",
                                    "video/*",
                                    "audio/*",
                                    "application/pdf",
                                    "application/vnd.openxmlformats-officedocument.presentationml.presentation"
                                )
                            )
                        }
                    return try {
                        fileChooserLauncher.launch(intent)
                        true
                    } catch (_: ActivityNotFoundException) {
                        fileUploadCallback?.onReceiveValue(null)
                        fileUploadCallback = null
                        Toast.makeText(
                            this@MainActivity,
                            "No app available to select files.",
                            Toast.LENGTH_SHORT
                        ).show()
                        false
                    } catch (_: SecurityException) {
                        fileUploadCallback?.onReceiveValue(null)
                        fileUploadCallback = null
                        Toast.makeText(
                            this@MainActivity,
                            "Permission denied while opening file selector.",
                            Toast.LENGTH_SHORT
                        ).show()
                        false
                    }
                }

                override fun onCreateWindow(
                    view: WebView?,
                    isDialog: Boolean,
                    isUserGesture: Boolean,
                    resultMsg: Message?
                ): Boolean {
                    if (!isUserGesture) return false
                    val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                    cleanupTempPopupWebView()

                    val popupWebView = WebView(this@MainActivity).apply {
                        settings.javaScriptEnabled = false
                        settings.domStorageEnabled = false
                        settings.allowFileAccess = false
                        settings.allowContentAccess = false
                        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                    }
                    tempPopupWebView = popupWebView

                    var handled = false
                    val handlePopupTarget: (Uri?) -> Unit = { targetUri ->
                        if (!handled && targetUri != null) {
                            // Ignore initial about:blank so window.open('') -> redirect flows work safely
                            if (!targetUri.toString().equals("about:blank", ignoreCase = true)) {
                                handled = true
                                if (isAllowedInternalUri(targetUri)) {
                                    if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                                        webView.loadUrl(targetUri.toString())
                                    }
                                } else {
                                    openExternalUri(targetUri)
                                }
                                mainHandler.post { cleanupTempPopupWebView(popupWebView) }
                            }
                        }
                    }

                    popupWebView.webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(
                            popupView: WebView?,
                            request: WebResourceRequest?
                        ): Boolean {
                            if (request?.isForMainFrame == false) return true
                            handlePopupTarget(request?.url)
                            return true
                        }

                        override fun onPageStarted(
                            popupView: WebView?,
                            url: String?,
                            favicon: Bitmap?
                        ) {
                            val parsed = parseUriSafe(url)
                            if (parsed != null && !parsed.toString().equals("about:blank", ignoreCase = true)) {
                                popupView?.stopLoading()
                                handlePopupTarget(parsed)
                            }
                        }

                        override fun onRenderProcessGone(
                            popupView: WebView?,
                            detail: RenderProcessGoneDetail?
                        ): Boolean {
                            mainHandler.post { cleanupTempPopupWebView(popupWebView) }
                            return true
                        }
                    }

                    val cleanupTask = Runnable { cleanupTempPopupWebView(popupWebView) }
                    popupCleanupRunnable = cleanupTask
                    mainHandler.postDelayed(cleanupTask, 5000L)

                    transport.webView = popupWebView
                    resultMsg.sendToTarget()
                    return true
                }
            }
        }
        return targetWebView
    }

    private fun createErrorOverlay(): LinearLayout {
        val density = resources.displayMetrics.density
        val padH = (28 * density).toInt()
        val gap = (12 * density).toInt()

        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(brandBgColor)
            setPadding(padH, padH, padH, padH)
            visibility = View.GONE

            val title = TextView(this@MainActivity).apply {
                text = "Connection Lost"
                setTextColor(Color.WHITE)
                textSize = 20f
                gravity = Gravity.CENTER
            }
            val message = TextView(this@MainActivity).apply {
                text = "Unable to load VibeLife. Check your internet connection and try again."
                setTextColor(Color.parseColor("#B0BAC9"))
                textSize = 14f
                gravity = Gravity.CENTER
                setPadding(0, gap, 0, gap * 2)
            }
            val retryButton = Button(this@MainActivity).apply {
                text = "Retry"
                setOnClickListener {
                    errorOverlay.visibility = View.GONE
                    if (::webView.isInitialized) {
                        webView.loadUrl(lastSafeUrl)
                    }
                }
            }

            addView(title)
            addView(message)
            addView(retryButton)
        }
    }

    private fun resolveWebPermissionRequest(
        sourceWebView: WebView,
        request: PermissionRequest,
        allowPrompt: Boolean
    ) {
        if (isFinishing || isDestroyed || !::webView.isInitialized || sourceWebView !== webView) {
            safeDenyPermissionRequest(request)
            return
        }
        val origin = request.origin
        if (origin == null || !isAllowedInternalUri(origin)) {
            safeDenyPermissionRequest(request)
            return
        }
        val requestedResources = request.resources.filter {
            it == PermissionRequest.RESOURCE_VIDEO_CAPTURE ||
                it == PermissionRequest.RESOURCE_AUDIO_CAPTURE
        }
        if (requestedResources.isEmpty()) {
            safeDenyPermissionRequest(request)
            return
        }

        val missingAndroidPermissions = mutableListOf<String>()
        val needsVideo = PermissionRequest.RESOURCE_VIDEO_CAPTURE in requestedResources
        val needsAudio = PermissionRequest.RESOURCE_AUDIO_CAPTURE in requestedResources

        if (needsVideo && !hasPermission(Manifest.permission.CAMERA)) {
            missingAndroidPermissions.add(Manifest.permission.CAMERA)
        }
        if (needsAudio && !hasPermission(Manifest.permission.RECORD_AUDIO)) {
            missingAndroidPermissions.add(Manifest.permission.RECORD_AUDIO)
        }

        if (allowPrompt && missingAndroidPermissions.isNotEmpty()) {
            if (isPermissionDialogActive) {
                if (queuedPermissionRequests.none { it.second == request }) {
                    queuedPermissionRequests.add(sourceWebView to request)
                }
                return
            }
            pendingPermissionRequest = request
            pendingPermissionSourceWebView = sourceWebView
            isPermissionDialogActive = true
            try {
                permissionLauncher.launch(missingAndroidPermissions.toTypedArray())
            } catch (_: Exception) {
                isPermissionDialogActive = false
                pendingPermissionRequest = null
                pendingPermissionSourceWebView = null
                safeDenyPermissionRequest(request)
            }
            return
        }

        val grantedResources = requestedResources.filter { resource ->
            when (resource) {
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> hasPermission(Manifest.permission.CAMERA)
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> hasPermission(Manifest.permission.RECORD_AUDIO)
                else -> false
            }
        }.toTypedArray()

        if (grantedResources.isNotEmpty()) {
            if (safeGrantPermissionRequest(request, grantedResources)) {
                // When the WebMessageListener bridge is active, actual WebRTC tracks drive audio/wake state.
                // Older WebViews without WEB_MESSAGE_LISTENER keep this grant-based fallback.
                if (!isMediaBridgeActive) {
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE in grantedResources) {
                        isAudioCaptureActive = true
                        enterCommunicationAudioMode()
                    }
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE in grantedResources) {
                        isVideoCaptureActive = true
                        updateKeepScreenOn()
                    }
                }
            }
        } else {
            Toast.makeText(
                this,
                "Camera or microphone permission is required for calls and live rooms.",
                Toast.LENGTH_SHORT
            ).show()
            safeDenyPermissionRequest(request)
        }
    }

    private fun safeGrantPermissionRequest(
        request: PermissionRequest,
        resources: Array<String>
    ): Boolean {
        return try {
            request.grant(resources)
            true
        } catch (_: IllegalStateException) {
            false
        }
    }

    private fun safeDenyPermissionRequest(request: PermissionRequest) {
        try {
            request.deny()
        } catch (_: IllegalStateException) {
            // Request was already canceled or invalidated by WebView
        }
    }

    private fun clearPendingAndQueuedPermissions() {
        pendingPermissionRequest?.let { safeDenyPermissionRequest(it) }
        pendingPermissionRequest = null
        pendingPermissionSourceWebView = null
        isPermissionDialogActive = false
        val queued = queuedPermissionRequests.toList()
        queuedPermissionRequests.clear()
        queued.forEach { safeDenyPermissionRequest(it.second) }
    }

    private fun registerMediaStateBridge(targetWebView: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            isMediaBridgeActive = false
            return
        }
        try {
            WebViewCompat.addWebMessageListener(
                targetWebView,
                mediaBridgeName,
                allowedBridgeOrigins
            ) { view, message, sourceOrigin, isMainFrame, _ ->
                runOnUiThread {
                    if (isFinishing || isDestroyed || !::webView.isInitialized || view !== webView) {
                        return@runOnUiThread
                    }
                    if (!isMainFrame) return@runOnUiThread
                    if (!isAllowedInternalUri(sourceOrigin)) return@runOnUiThread
                    val parsedState = parseMediaBridgePayload(message.data) ?: return@runOnUiThread
                    applyNativeMediaState(parsedState.first, parsedState.second)
                }
            }
            isMediaBridgeActive = true
        } catch (_: Exception) {
            isMediaBridgeActive = false
        }
    }

    private fun parseMediaBridgePayload(rawData: String?): Pair<Boolean, Boolean>? {
        if (rawData.isNullOrBlank()) return null
        if (rawData.toByteArray(Charsets.UTF_8).size > mediaBridgeMaxBytes) return null
        return try {
            val json = JSONObject(rawData)
            val keys = mutableSetOf<String>()
            val iter = json.keys()
            while (iter.hasNext()) {
                keys.add(iter.next())
            }
            if (keys != expectedBridgeKeys) return null
            val typeValue = json.opt("type") as? String ?: return null
            if (typeValue != mediaBridgeMessageType) return null
            val audioValue = json.opt("audioActive")
            val videoValue = json.opt("videoActive")
            if (audioValue !is Boolean || videoValue !is Boolean) return null
            audioValue to videoValue
        } catch (_: Exception) {
            null
        }
    }

    private fun applyNativeMediaState(audioActive: Boolean, videoActive: Boolean) {
        isAudioCaptureActive = audioActive
        isVideoCaptureActive = videoActive
        if (audioActive) {
            enterCommunicationAudioMode()
        } else {
            restoreAudioMode()
        }
        updateKeepScreenOn()
    }

    private fun resetNativeMediaState() {
        isAudioCaptureActive = false
        isVideoCaptureActive = false
        restoreAudioMode()
        updateKeepScreenOn()
    }

    private fun hasPermission(permission: String): Boolean {
        return ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED
    }

    private fun enterCommunicationAudioMode() {
        val manager = audioManager ?: return
        if (ownsCommunicationAudioMode) {
            return
        }
        val currentMode = manager.mode
        if (currentMode == AudioManager.MODE_IN_CALL ||
            currentMode == AudioManager.MODE_RINGTONE ||
            currentMode == AudioManager.MODE_IN_COMMUNICATION
        ) {
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R &&
            currentMode == AudioManager.MODE_CALL_SCREENING
        ) {
            return
        }
        previousAudioMode = currentMode
        manager.mode = AudioManager.MODE_IN_COMMUNICATION
        ownsCommunicationAudioMode = true
    }

    private fun restoreAudioMode() {
        if (!ownsCommunicationAudioMode) {
            previousAudioMode = null
            return
        }
        val manager = audioManager
        val prevMode = previousAudioMode
        ownsCommunicationAudioMode = false
        previousAudioMode = null
        if (manager != null && prevMode != null && manager.mode == AudioManager.MODE_IN_COMMUNICATION) {
            manager.mode = prevMode
        }
    }

    private fun updateKeepScreenOn() {
        if (customView != null || isVideoCaptureActive) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    private fun hideCustomView() {
        val view = customView ?: return
        customView = null
        rootContainer.removeView(view)
        if (::webView.isInitialized) {
            webView.visibility = View.VISIBLE
        }
        val controller = WindowInsetsControllerCompat(window, rootContainer)
        controller.show(WindowInsetsCompat.Type.systemBars())
        controller.isAppearanceLightStatusBars = false
        controller.isAppearanceLightNavigationBars = false
        ViewCompat.requestApplyInsets(rootContainer)
        val callback = customViewCallback
        customViewCallback = null
        safeInvokeCustomViewHidden(callback)
        updateKeepScreenOn()
    }

    private fun safeInvokeCustomViewHidden(callback: WebChromeClient.CustomViewCallback?) {
        try {
            callback?.onCustomViewHidden()
        } catch (_: Exception) {
            // Ignore callback errors if the WebView renderer was already torn down
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.action != Intent.ACTION_VIEW) return
        val dataUrl = intent.dataString
        if (!dataUrl.isNullOrBlank()) {
            val dataUri = parseUriSafe(dataUrl)
            if (::webView.isInitialized && dataUri != null && isAllowedDeepLinkUri(dataUri)) {
                lastSafeUrl = dataUri.toString()
                errorOverlay.visibility = View.GONE
                webView.loadUrl(lastSafeUrl)
            }
        }
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) webView.onResume()
        if (isAudioCaptureActive) {
            enterCommunicationAudioMode()
        }
        updateKeepScreenOn()
    }

    override fun onPause() {
        CookieManager.getInstance().flush()
        if (::webView.isInitialized) webView.onPause()
        restoreAudioMode()
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        super.onPause()
    }

    override fun onDestroy() {
        clearPendingAndQueuedPermissions()
        fileUploadCallback?.onReceiveValue(null)
        fileUploadCallback = null
        hideCustomView()
        cleanupTempPopupWebView()
        mainHandler.removeCallbacksAndMessages(null)
        resetNativeMediaState()
        audioManager = null
        CookieManager.getInstance().flush()
        if (::webView.isInitialized) {
            destroyWebViewSafely(webView)
        }
        super.onDestroy()
    }

    private fun destroyWebViewSafely(target: WebView) {
        target.stopLoading()
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            try {
                WebViewCompat.removeWebMessageListener(target, mediaBridgeName)
            } catch (_: Exception) {
                // Ignore if listener was not registered on this WebView (e.g., popup redirector)
            }
        }
        target.webChromeClient = null
        target.webViewClient = WebViewClient()
        target.setDownloadListener(null)
        (target.parent as? ViewGroup)?.removeView(target)
        target.destroy()
    }

    private fun cleanupTempPopupWebView(expectedPopup: WebView? = null) {
        val current = tempPopupWebView
        if (expectedPopup != null && current !== expectedPopup) {
            return
        }
        popupCleanupRunnable?.let { mainHandler.removeCallbacks(it) }
        popupCleanupRunnable = null
        current?.let { popup ->
            destroyWebViewSafely(popup)
        }
        tempPopupWebView = null
    }

    private fun parseUriSafe(rawUrl: String?): Uri? {
        if (rawUrl.isNullOrBlank()) return null
        return try {
            Uri.parse(rawUrl)
        } catch (_: Exception) {
            null
        }
    }

    private fun isHttpsUri(uri: Uri): Boolean {
        val scheme = uri.scheme ?: return false
        val host = uri.host ?: return false
        return scheme.equals("https", ignoreCase = true) && host.isNotBlank()
    }

    private fun isAllowedInternalUri(uri: Uri): Boolean {
        if (!isHttpsUri(uri)) return false
        if (!uri.userInfo.isNullOrEmpty() || !uri.encodedUserInfo.isNullOrEmpty()) return false
        val authority = uri.authority.orEmpty()
        val encodedAuthority = uri.encodedAuthority.orEmpty()
        if (authority.contains("@") || authority.contains("\\")) return false
        if (encodedAuthority.contains("@") || encodedAuthority.contains("\\") ||
            encodedAuthority.contains("%40", ignoreCase = true)
        ) return false
        if (uri.port != -1 && uri.port != 443) return false
        val host = uri.host ?: return false
        return host.equals(allowedHost, ignoreCase = true)
    }

    private fun isAllowedDeepLinkUri(uri: Uri): Boolean {
        if (!isAllowedInternalUri(uri)) return false
        val rawPath = uri.path.orEmpty()
        val encodedPath = uri.encodedPath.orEmpty()
        val lowerEncoded = encodedPath.lowercase()
        if (lowerEncoded == "/api" || lowerEncoded.startsWith("/api/")) return false
        if (rawPath.contains("..") || rawPath.contains("\\")) return false
        if (lowerEncoded.contains("%2e%2e") || lowerEncoded.contains("%5c") || lowerEncoded.contains("\\")) {
            return false
        }
        return true
    }

    private fun openExternalUri(uri: Uri): Boolean {
        val scheme = uri.scheme?.lowercase() ?: return false
        if (scheme !in allowedExternalSchemes) return false
        return try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
            true
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(
                this,
                "No app available to open this link.",
                Toast.LENGTH_SHORT
            ).show()
            false
        } catch (_: SecurityException) {
            Toast.makeText(
                this,
                "Unable to open this link.",
                Toast.LENGTH_SHORT
            ).show()
            false
        }
    }

    private fun resolveStartUrl(intent: Intent?): String {
        if (intent?.action == Intent.ACTION_VIEW) {
            val dataUrl = intent.dataString
            if (!dataUrl.isNullOrBlank()) {
                val dataUri = parseUriSafe(dataUrl)
                if (dataUri != null && isAllowedDeepLinkUri(dataUri)) {
                    return dataUri.toString()
                }
            }
        }
        return "$vibeBaseUrl/app"
    }
}

