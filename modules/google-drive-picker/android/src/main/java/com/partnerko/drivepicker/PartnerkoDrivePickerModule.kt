package com.partnerko.drivepicker

import android.accounts.Account
import android.app.Activity
import android.content.Intent
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.ClearTokenRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope
import com.google.android.gms.tasks.Task
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

class PartnerkoDrivePickerModule : Module() {
  companion object {
    private const val DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file"
    private const val AUTHORIZATION_REQUEST_CODE = 59431
  }

  private val authorizationMutex = Mutex()
  private var pendingAuthorization:
    CancellableContinuation<AuthorizationResult>? = null

  override fun definition() = ModuleDefinition {
    Name("PartnerkoDrivePicker")

    AsyncFunction("pickSharedFile") Coroutine { accountEmail: String ->
      val result = authorize(accountEmail, showPicker = true)
      val accessToken = result.accessToken
        ?: throw IllegalStateException("Google Drive access was not granted.")
      val pickedIds = result.tokenResponseParams?.getString("picked_file_ids")
        ?.split(',')
        ?.map(String::trim)
        ?.filter(String::isNotEmpty)
        .orEmpty()

      if (pickedIds.size != 1) {
        throw IllegalStateException(
          if (pickedIds.isEmpty()) {
            "No file was selected in Google Drive."
          } else {
            "Select one Partnerko shared list at a time."
          },
        )
      }

      mapOf(
        "fileId" to pickedIds.single(),
        "accessToken" to accessToken,
      )
    }

    AsyncFunction("getAccessToken") Coroutine { accountEmail: String ->
      authorize(accountEmail, showPicker = false).accessToken
        ?: throw IllegalStateException("Google Drive access was not granted.")
    }

    AsyncFunction("clearAccessToken") Coroutine { accessToken: String ->
      val context = appContext.reactContext
        ?: throw IllegalStateException("The app context is not available.")
      Identity.getAuthorizationClient(context)
        .clearToken(ClearTokenRequest.builder().setToken(accessToken).build())
        .awaitTask()
    }

    OnActivityResult { activity, payload ->
      val (requestCode, resultCode, data) = payload
      if (requestCode != AUTHORIZATION_REQUEST_CODE) {
        return@OnActivityResult
      }

      val continuation = pendingAuthorization ?: return@OnActivityResult
      pendingAuthorization = null

      if (data != null) {
        try {
          val result = Identity.getAuthorizationClient(activity)
            .getAuthorizationResultFromIntent(data)
          continuation.resume(result)
          return@OnActivityResult
        } catch (error: Exception) {
          if (resultCode != Activity.RESULT_CANCELED) {
            continuation.resumeWithException(error)
            return@OnActivityResult
          }
        }
      }

      continuation.resumeWithException(
        IllegalStateException("Google Drive authorization was cancelled."),
      )
    }
  }

  private suspend fun authorize(
    accountEmail: String,
    showPicker: Boolean,
  ): AuthorizationResult = authorizationMutex.withLock {
    val normalizedEmail = accountEmail.trim()
    if (!normalizedEmail.contains('@')) {
      throw IllegalArgumentException("The selected Google account email is invalid.")
    }

    val activity = appContext.currentActivity
      ?: throw IllegalStateException("Open Partnerko in the foreground to authorize Google Drive.")

    val requestBuilder = AuthorizationRequest.builder()
      .setAccount(Account(normalizedEmail, "com.google"))
      .setRequestedScopes(listOf(Scope(DRIVE_FILE_SCOPE)))
      .setOptOutIncludingGrantedScopes(true)

    if (showPicker) {
      requestBuilder
        .setPrompt(AuthorizationRequest.Prompt.CONSENT)
        .addResourceParameter(
          AuthorizationRequest.ResourceParameter.PICKER_OAUTH_TRIGGER,
          "true",
        )
    }

    val client = Identity.getAuthorizationClient(activity)
    val initial = client.authorize(requestBuilder.build()).awaitTask()
    if (!initial.hasResolution()) {
      return@withLock initial
    }

    val pendingIntent = initial.pendingIntent
      ?: throw IllegalStateException("Google did not provide an authorization screen.")
    val resolved = awaitAuthorizationResolution(activity, pendingIntent.intentSender)
    if (resolved.accessToken.isNullOrBlank()) {
      throw IllegalStateException("Google Drive access was not granted.")
    }

    resolved
  }

  private suspend fun awaitAuthorizationResolution(
    activity: Activity,
    intentSender: android.content.IntentSender,
  ): AuthorizationResult = suspendCancellableCoroutine { continuation ->
    if (pendingAuthorization != null) {
      continuation.resumeWithException(
        IllegalStateException("A Google authorization request is already in progress."),
      )
      return@suspendCancellableCoroutine
    }

    pendingAuthorization = continuation
    continuation.invokeOnCancellation {
      if (pendingAuthorization === continuation) {
        pendingAuthorization = null
      }
    }

    activity.runOnUiThread {
      if (pendingAuthorization !== continuation) {
        return@runOnUiThread
      }

      try {
        @Suppress("DEPRECATION")
        activity.startIntentSenderForResult(
          intentSender,
          AUTHORIZATION_REQUEST_CODE,
          null,
          0,
          0,
          0,
          null,
        )
      } catch (error: Exception) {
        pendingAuthorization = null
        continuation.resumeWithException(error)
      }
    }
  }

  private suspend fun <T> Task<T>.awaitTask(): T =
    suspendCancellableCoroutine { continuation ->
      addOnCompleteListener { task ->
        if (!continuation.isActive) {
          return@addOnCompleteListener
        }
        if (task.isSuccessful) {
          continuation.resume(task.result)
        } else {
          continuation.resumeWithException(
            task.exception ?: IllegalStateException("Google authorization failed."),
          )
        }
      }
    }
}
